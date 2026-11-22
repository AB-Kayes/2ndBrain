from __future__ import annotations

import hashlib
import math
import os
import subprocess
from pathlib import Path

import pytest

from adapters.vector.chroma_adapter import ChromaVectorStore
from application.search_service import SearchService
from application.vault_service import VaultService, sanitize_relative_path
from config.settings import Settings
from domain.errors import (
    EmbedProviderError,
    InvalidPreviewTokenError,
    PathSecurityError,
    ValidationError,
    VectorStoreError,
)
from infra.database import Database


class DeterministicStubEmbedder:
    """Fast local bag-of-words hashed embedder for deterministic consistency tests."""

    def __init__(self, dims: int = 64) -> None:
        self._dims = dims
        self.fail_next = False

    @property
    def embedding_dimensions(self) -> int:
        return self._dims

    @property
    def model_name(self) -> str:
        return "stub-hash-embedder"

    async def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if self.fail_next:
            self.fail_next = False
            raise EmbedProviderError("Simulated embedder crash")
        out: list[list[float]] = []
        for text in texts:
            vec = [0.0] * self._dims
            tokens = [t.lower() for t in text.split() if t.strip()]
            for tok in tokens:
                digest = hashlib.sha256(tok.encode("utf-8")).digest()
                idx = digest[0] % self._dims
                sign = 1.0 if (digest[1] % 2 == 0) else -1.0
                vec[idx] += sign
            norm = math.sqrt(sum(v * v for v in vec)) or 1.0
            out.append([v / norm for v in vec])
        return out


async def _make_stack(
    tmp_path: Path,
    allowed_roots: str = "",
) -> tuple[
    Settings, Database, DeterministicStubEmbedder, ChromaVectorStore, VaultService, SearchService
]:
    settings = Settings(
        environment="test",
        data_dir=tmp_path / "data",
        vault_dir=tmp_path / "data" / "vault",
        chroma_dir=tmp_path / "data" / "chroma",
        sqlite_path=tmp_path / "data" / "second_brain.db",
        allowed_obsidian_roots=allowed_roots,
    )
    db = Database(settings.sqlite_path)
    await db.initialize()
    embedder = DeterministicStubEmbedder()
    store = ChromaVectorStore(settings.chroma_dir)
    vault = VaultService(settings=settings, db=db, embedder=embedder, vector_store=store)
    search = SearchService(db=db, embedder=embedder, vector_store=store)
    return settings, db, embedder, store, vault, search


async def test_failed_edit_embedding_preserves_previous_working_index(tmp_path: Path) -> None:
    _, _, embedder, _, vault, search = await _make_stack(tmp_path)

    created = await vault.create_note(
        title="Database Architecture",
        content="ChromaDB stores semantic vectors for fast retrieval.",
    )
    old_hash = created["indexed_hash"]
    assert created["index_status"] == "indexed"
    assert old_hash is not None

    # Simulate embedder failure during edit
    embedder.fail_next = True
    failed_edit = await vault.update_note(
        created["id"],
        content="Completely updated quantum biology text that failed to embed.",
    )
    assert failed_edit["index_status"] == "failed"
    assert failed_edit["indexed_hash"] == old_hash  # Previous version preserved!

    # Search MUST still find the previous working indexed version
    res = await search.semantic_search("ChromaDB semantic vectors")
    assert len(res.hits) == 1
    assert res.hits[0].note_id == created["id"]

    # Reconciliation heals the note cleanly once embedder recovers
    report = await vault.reconcile_index()
    assert report.reindexed_notes == 1
    healed = await vault.get_note_detail(created["id"])
    assert healed["index_status"] == "indexed"
    assert healed["indexed_hash"] == healed["content_hash"]


async def test_crash_window_1_after_chroma_insert_before_sqlite_commit(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, _, store, vault, search = await _make_stack(tmp_path)

    created = await vault.create_note(
        title="Crash Window 1",
        content="Original alpha content for retrieval.",
    )
    old_hash = created["indexed_hash"]

    async def boom_sqlite(*_args, **_kwargs):
        raise RuntimeError("Simulated crash before SQLite indexed_hash commit")

    monkeypatch.setattr(vault, "_commit_indexed_sqlite_state", boom_sqlite)
    with pytest.raises(RuntimeError, match="Simulated crash"):
        await vault.update_note(created["id"], content="Updated beta content inserted in Chroma.")

    # Both versions exist in Chroma right now, but SQLite points to old_hash -> zero duplicates!
    keys_before = await store.list_all_chunk_keys()
    hashes_for_note = {ch for _, nid, ch in keys_before if nid == created["id"]}
    assert len(hashes_for_note) == 2

    sem = await search.semantic_search("Original alpha content")
    assert [h.note_id for h in sem.hits].count(created["id"]) == 1
    assert "Original alpha" in sem.hits[0].snippet

    # Restore SQLite commit and run reconciliation -> cuts over to new hash & purges old vectors
    monkeypatch.undo()
    report = await vault.reconcile_index()
    assert report.reindexed_notes == 1
    keys_after = await store.list_all_chunk_keys()
    after_hashes = {ch for _, nid, ch in keys_after if nid == created["id"]}
    assert len(after_hashes) == 1
    assert old_hash not in after_hashes


async def test_crash_window_2_and_3_after_sqlite_commit_and_during_old_vector_delete(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _, _, store, vault, search = await _make_stack(tmp_path)

    created = await vault.create_note(
        title="Crash Window 2",
        content="Version one text about graphs.",
    )

    async def fail_old_delete(*_args, **_kwargs):
        raise VectorStoreError("Simulated crash while deleting old Chroma vectors")

    monkeypatch.setattr(store, "delete_note_versions_except", fail_old_delete)
    updated = await vault.update_note(
        created["id"],
        content="Version two text about transformers.",
    )
    assert updated["index_status"] == "indexed"

    # Both versions exist in Chroma, yet semantic search MUST filter strictly to active indexed_hash
    keys_before = await store.list_all_chunk_keys()
    assert len({ch for _, nid, ch in keys_before if nid == created["id"]}) == 2

    sem = await search.semantic_search("Version one graphs Version two transformers")
    assert [h.note_id for h in sem.hits].count(created["id"]) == 1
    assert "Version two" in sem.hits[0].snippet

    # Startup reconciliation cleans up the stale old version vectors
    monkeypatch.undo()
    report = await vault.reconcile_index()
    assert report.purged_orphan_chunks >= 1
    assert report.purged_orphan_centroids >= 1
    keys_after = await store.list_all_chunk_keys()
    assert {ch for _, nid, ch in keys_after if nid == created["id"]} == {updated["indexed_hash"]}


async def test_crash_window_4_orphan_managed_file_registered_on_reconcile(
    tmp_path: Path,
) -> None:
    _, _, _, _, vault, search = await _make_stack(tmp_path)

    # Drop a managed Markdown file directly into data/vault/ with no SQLite record
    orphan_path = vault.vault_dir / "notes" / "orphan-crash.md"
    orphan_path.parent.mkdir(parents=True, exist_ok=True)
    orphan_path.write_text("# Orphan Note\nDiscovered automatically on startup.", encoding="utf-8")

    report = await vault.reconcile_index()
    assert report.registered_orphan_files == 1

    listed = await vault.list_notes()
    assert listed["total"] == 1
    assert listed["items"][0]["title"] == "Orphan Note"
    kw = await search.keyword_search("Discovered automatically")
    assert len(kw.hits) == 1


async def test_delete_cleans_sqlite_fts_chroma_and_disk(tmp_path: Path) -> None:
    _, _, _, store, vault, search = await _make_stack(tmp_path)

    created = await vault.create_note(title="Temp Note", content="Ephemeral delete target.")
    managed_file = vault.vault_dir / created["relative_path"]
    assert managed_file.is_file()

    await vault.delete_note(created["id"])
    assert not managed_file.exists()
    assert await store.count_chunks() == 0
    assert (await search.keyword_search("Ephemeral")).hits == []
    assert (await search.semantic_search("Ephemeral")).hits == []


async def test_obsidian_3_hash_sync_conflict_matrix_and_missing_source(tmp_path: Path) -> None:
    obsidian_root = tmp_path / "ObsidianVaults"
    my_vault = obsidian_root / "StudyVault"
    my_vault.mkdir(parents=True)

    note_a = my_vault / "programming.md"
    note_b = my_vault / "algorithms.md"
    note_c = my_vault / "temporary.md"
    note_a.write_text("# Programming\nOriginal source v1.", encoding="utf-8")
    note_b.write_text("# Algorithms\nGraph traversal v1.", encoding="utf-8")
    note_c.write_text("# Temporary\nWill disappear later.", encoding="utf-8")

    _, _, _, _, vault, _ = await _make_stack(tmp_path, allowed_roots=str(obsidian_root))

    # Step 1: Initial preview & confirmed sync
    pv1 = await vault.preview_obsidian_sync(str(my_vault))
    assert pv1.counts["new"] == 3

    with pytest.raises(ValidationError):
        await vault.commit_obsidian_sync(pv1.preview_token, confirmed=False)

    res1 = await vault.commit_obsidian_sync(pv1.preview_token, confirmed=True)
    assert res1["summary"]["imported_new"] == 3

    # Token cannot be reused
    with pytest.raises(InvalidPreviewTokenError):
        await vault.commit_obsidian_sync(pv1.preview_token, confirmed=True)

    notes_by_title = {n["title"]: n for n in (await vault.list_notes())["items"]}

    # Step 2: Mutate states to trigger all 4 branches of the 3-hash matrix:
    # - note_a: BOTH source AND managed edited -> CONFLICT
    note_a.write_text("# Programming\nSource edited in Obsidian v2.", encoding="utf-8")
    await vault.update_note(
        notes_by_title["Programming"]["id"], "# Programming\nManaged edited in Second Brain."
    )

    # - note_b: ONLY managed edited -> LOCAL_PRESERVED
    await vault.update_note(notes_by_title["Algorithms"]["id"], "# Algorithms\nEnhanced locally.")

    # - note_c: source deleted on disk -> SOURCE_MISSING (never auto-deleted)
    note_c.unlink()

    # - note_d: brand new file added in Obsidian -> NEW
    note_d = my_vault / "rag.md"
    note_d.write_text("# RAG\nFresh note from Obsidian.", encoding="utf-8")

    pv2 = await vault.preview_obsidian_sync(str(my_vault))
    assert pv2.counts["conflict"] == 1
    assert pv2.counts["local_preserved"] == 1
    assert pv2.counts["source_missing"] == 1
    assert pv2.counts["new"] == 1

    # Commit keeping managed on conflict (default)
    res2 = await vault.commit_obsidian_sync(pv2.preview_token, confirmed=True)
    assert res2["summary"]["conflicts_kept_managed"] == 1
    assert res2["summary"]["local_preserved"] == 1
    assert res2["summary"]["source_missing_marked"] == 1
    assert res2["summary"]["imported_new"] == 1

    # Verify original Obsidian file was NEVER modified by Second Brain
    assert "Source edited in Obsidian v2." in note_a.read_text(encoding="utf-8")

    # Verify managed copies & statuses
    detail_a = await vault.get_note_detail(notes_by_title["Programming"]["id"])
    assert detail_a["sync_status"] == "conflict"
    assert "Managed edited in Second Brain." in detail_a["raw_content"]

    detail_b = await vault.get_note_detail(notes_by_title["Algorithms"]["id"])
    assert detail_b["sync_status"] == "local_modified"
    assert "Enhanced locally." in detail_b["raw_content"]

    detail_c = await vault.get_note_detail(notes_by_title["Temporary"]["id"])
    assert detail_c["sync_status"] == "source_missing"

    # Step 3: Resolve conflict with keep_both strategy
    pv3 = await vault.preview_obsidian_sync(str(my_vault))
    res3 = await vault.commit_obsidian_sync(
        pv3.preview_token,
        confirmed=True,
        default_conflict_strategy="keep_both",
    )
    assert res3["summary"]["conflicts_kept_both"] == 1
    assert (await vault.list_notes())["total"] == 5


async def test_path_security_allowlist_traversal_and_junction_rejection(tmp_path: Path) -> None:
    allowed = tmp_path / "AllowedRoot"
    outside = tmp_path / "OutsideSecret"
    allowed.mkdir()
    outside.mkdir()
    (outside / "secret.md").write_text("# Secret\nDo not read.", encoding="utf-8")

    _, _, _, _, vault, _ = await _make_stack(tmp_path, allowed_roots=str(allowed))

    # Unallowlisted path rejected
    with pytest.raises(PathSecurityError):
        await vault.preview_obsidian_sync(str(outside))

    # Upload path traversal rejected
    for bad in (
        "../escape.md",
        "sub/../../escape.md",
        "/etc/passwd",
        "C:\\Windows\\win.ini",
        "a\x00b.md",
    ):
        with pytest.raises(PathSecurityError):
            sanitize_relative_path(bad)

    # Windows NTFS directory junction pointing outside allowlisted root MUST be skipped/rejected
    if os.name == "nt":
        junction_dir = allowed / "sneaky_junction"
        proc = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(junction_dir), str(outside)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            # Using junction directly as root is rejected
            with pytest.raises(PathSecurityError):
                await vault.preview_obsidian_sync(str(junction_dir))

            # Traversing parent skips the junction directory completely
            pv = await vault.preview_obsidian_sync(str(allowed))
            assert pv.counts["new"] == 0
            assert pv.counts["skipped"] >= 1
            assert not any("secret.md" in item.relative_path for item in pv.items)
