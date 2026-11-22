from __future__ import annotations

import re

from domain.models import NoteChunk, ParsedDocument

_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*$")


def _split_text_recursive(
    text: str,
    base_offset: int,
    chunk_size: int,
    chunk_overlap: int,
) -> list[tuple[str, int, int]]:
    """Split text into overlapping segments while preserving character offsets."""
    cleaned = text.strip()
    if not cleaned:
        return []

    leading_ws = len(text) - len(text.lstrip())
    start_base = base_offset + leading_ws

    if len(cleaned) <= chunk_size:
        return [(cleaned, start_base, start_base + len(cleaned))]

    segments: list[tuple[str, int, int]] = []
    pos = 0
    total_len = len(cleaned)
    safe_overlap = min(chunk_overlap, max(0, chunk_size // 2))

    while pos < total_len:
        end = min(total_len, pos + chunk_size)
        if end < total_len:
            window = cleaned[pos:end]
            # Prefer paragraph, then newline, then sentence, then whitespace boundary.
            split_at = -1
            for sep in ("\n\n", "\n", ". ", "? ", "! ", " "):
                candidate = window.rfind(sep)
                if candidate >= int(chunk_size * 0.45):
                    split_at = candidate + len(sep)
                    break
            if split_at > 0:
                end = pos + split_at

        piece_raw = cleaned[pos:end]
        piece = piece_raw.strip()
        if piece:
            lead = len(piece_raw) - len(piece_raw.lstrip())
            seg_start = start_base + pos + lead
            segments.append((piece, seg_start, seg_start + len(piece)))

        if end >= total_len:
            break
        next_pos = max(pos + 1, end - safe_overlap)
        pos = next_pos

    return segments


def _split_markdown_sections(raw_content: str) -> list[tuple[str, str, int]]:
    """Split Markdown into heading-scoped sections with (heading_path, text, start_char)."""
    lines = raw_content.splitlines(keepends=True)
    sections: list[tuple[str, str, int]] = []
    heading_stack: list[tuple[int, str]] = []
    current_lines: list[str] = []
    current_start = 0
    cursor = 0
    in_fence = False

    def flush() -> None:
        nonlocal current_lines
        section_text = "".join(current_lines)
        if section_text.strip():
            path_str = " > ".join(title for _, title in heading_stack)
            sections.append((path_str, section_text, current_start))
        current_lines = []

    for line in lines:
        stripped = line.lstrip()
        if stripped.startswith("```"):
            in_fence = not in_fence

        heading_match = None if in_fence else _HEADING_RE.match(line.rstrip("\r\n"))
        if heading_match:
            flush()
            level = len(heading_match.group(1))
            title = heading_match.group(2).strip()
            while heading_stack and heading_stack[-1][0] >= level:
                heading_stack.pop()
            heading_stack.append((level, title))
            current_start = cursor
            current_lines = [line]
        else:
            if not current_lines:
                current_start = cursor
            current_lines.append(line)

        cursor += len(line)

    flush()
    return sections


def chunk_document(
    note_id: str,
    content_hash: str,
    parsed: ParsedDocument,
    chunk_size: int = 900,
    chunk_overlap: int = 150,
) -> list[NoteChunk]:
    """Produce deterministic versioned NoteChunk records with offsets and metadata."""
    chunks: list[NoteChunk] = []

    if parsed.file_type == "pdf":
        cursor = 0
        for page_num, page_text in parsed.pages:
            marker = f"[Page {page_num}]\n"
            found = parsed.raw_content.find(marker, cursor)
            page_offset = (found + len(marker)) if found != -1 else cursor
            segs = _split_text_recursive(
                page_text,
                base_offset=page_offset,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
            )
            for seg_text, seg_start, seg_end in segs:
                idx = len(chunks)
                chunks.append(
                    NoteChunk(
                        chunk_id=f"{note_id}::{content_hash}::chunk_{idx}",
                        note_id=note_id,
                        content_hash=content_hash,
                        chunk_index=idx,
                        text=seg_text,
                        heading_path=f"Page {page_num}",
                        start_char=seg_start,
                        end_char=seg_end,
                        page_number=page_num,
                    )
                )
            cursor = page_offset + len(page_text)
        return chunks

    if parsed.file_type == "md":
        body_offset = parsed.raw_content.find(parsed.body_text)
        if body_offset < 0:
            body_offset = 0
        sections = _split_markdown_sections(parsed.body_text)
        for heading_path, sec_text, rel_start in sections:
            segs = _split_text_recursive(
                sec_text,
                base_offset=body_offset + rel_start,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
            )
            for seg_text, seg_start, seg_end in segs:
                idx = len(chunks)
                chunks.append(
                    NoteChunk(
                        chunk_id=f"{note_id}::{content_hash}::chunk_{idx}",
                        note_id=note_id,
                        content_hash=content_hash,
                        chunk_index=idx,
                        text=seg_text,
                        heading_path=heading_path,
                        start_char=seg_start,
                        end_char=seg_end,
                        page_number=None,
                    )
                )
        return chunks

    # Plain text
    segs = _split_text_recursive(
        parsed.raw_content,
        base_offset=0,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
    )
    for seg_text, seg_start, seg_end in segs:
        idx = len(chunks)
        chunks.append(
            NoteChunk(
                chunk_id=f"{note_id}::{content_hash}::chunk_{idx}",
                note_id=note_id,
                content_hash=content_hash,
                chunk_index=idx,
                text=seg_text,
                heading_path="",
                start_char=seg_start,
                end_char=seg_end,
                page_number=None,
            )
        )
    return chunks
