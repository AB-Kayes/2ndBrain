"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Columns2,
  Eye,
  FileText,
  Hash,
  Layers,
  Loader2,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  FileTypeBadge,
  IndexStatusBadge,
  SyncStatusBadge,
} from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { IngestDialog } from "@/components/secondbrain/ingest-tabs";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/use-debounce";
import {
  deleteNote,
  getNoteDetail,
  listNotes,
  listTags,
  reindexNote,
  updateNote,
  type NoteDetail,
  type NoteSummary,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type ViewMode = "read" | "edit" | "split";

function NotesWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlNoteId = searchParams.get("note");
  const urlChunkParam = searchParams.get("chunk");
  const urlChunkIdx =
    urlChunkParam !== null && !Number.isNaN(Number(urlChunkParam))
      ? Number(urlChunkParam)
      : null;

  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [totalNotes, setTotalNotes] = useState(0);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [filterQuery, setFilterQuery] = useState("");
  const debouncedQuery = useDebounce(filterQuery, 200);
  const [selectedTag, setSelectedTag] = useState<string>("__all__");
  const [quickFilter, setQuickFilter] = useState<"all" | "md" | "pdf" | "conflict">("all");

  const [selectedNote, setSelectedNote] = useState<NoteDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("read");
  const [showInspector, setShowInspector] = useState(true);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const [notesRes, tagsRes] = await Promise.all([
        listNotes({
          q: debouncedQuery || undefined,
          tag: selectedTag === "__all__" ? undefined : selectedTag,
          file_type:
            quickFilter === "md" || quickFilter === "pdf" ? quickFilter : undefined,
          sync_status: quickFilter === "conflict" ? "conflict" : undefined,
          limit: 200,
        }),
        listTags(),
      ]);
      setNotes(notesRes.items);
      setTotalNotes(notesRes.total);
      setTags(tagsRes.tags);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load notes");
    } finally {
      setLoadingList(false);
    }
  }, [debouncedQuery, selectedTag, quickFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadDetail = useCallback(async (noteId: string) => {
    setLoadingDetail(true);
    try {
      const detail = await getNoteDetail(noteId);
      setSelectedNote(detail);
      setDraftTitle(detail.title);
      setDraftContent(detail.raw_content);
      if (detail.file_type === "pdf") {
        setViewMode("read");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load note");
      setSelectedNote(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // Load note detail ONLY when urlNoteId actually changes (prevents infinite fetch loop).
  useEffect(() => {
    if (!urlNoteId) return;
    let cancelled = false;
    setLoadingDetail(true);
    getNoteDetail(urlNoteId)
      .then((detail) => {
        if (cancelled) return;
        setSelectedNote(detail);
        setDraftTitle(detail.title);
        setDraftContent(detail.raw_content);
        if (detail.file_type === "pdf") {
          setViewMode("read");
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.error(err instanceof Error ? err.message : "Failed to load note");
        setSelectedNote(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [urlNoteId]);

  // Auto-select the first available note only when no ?note= is present in the URL.
  useEffect(() => {
    if (!urlNoteId && notes.length > 0) {
      router.replace(`/notes?note=${encodeURIComponent(notes[0].id)}`);
    }
  }, [urlNoteId, notes, router]);

  const selectNote = (noteId: string, chunkIdx?: number | null) => {
    const sp = new URLSearchParams();
    sp.set("note", noteId);
    if (chunkIdx !== undefined && chunkIdx !== null) {
      sp.set("chunk", String(chunkIdx));
    }
    const targetUrl = `/notes?${sp.toString()}`;
    if (noteId === urlNoteId && (chunkIdx ?? null) === urlChunkIdx) {
      void loadDetail(noteId);
      return;
    }
    router.push(targetUrl);
  };

  const isDirty =
    selectedNote !== null &&
    (draftContent !== selectedNote.raw_content || draftTitle !== selectedNote.title);

  const handleSave = useCallback(async () => {
    if (!selectedNote || !isDirty || selectedNote.file_type === "pdf") return;
    setSaving(true);
    try {
      const updated = await updateNote(selectedNote.id, {
        title: draftTitle.trim() || selectedNote.title,
        content: draftContent,
      });
      setSelectedNote(updated);
      setDraftTitle(updated.title);
      setDraftContent(updated.raw_content);
      toast.success(`Saved & version-indexed "${updated.title}".`);
      void loadList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }, [selectedNote, isDirty, draftTitle, draftContent, loadList]);

  // Ctrl+S / Cmd+S shortcut to save in editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        if (selectedNote && isDirty && selectedNote.file_type !== "pdf") {
          e.preventDefault();
          void handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedNote, isDirty, handleSave]);

  const handleReindex = async () => {
    if (!selectedNote) return;
    setReindexing(true);
    try {
      const updated = await reindexNote(selectedNote.id);
      setSelectedNote(updated);
      toast.success(`Re-indexed "${updated.title}" (${updated.chunk_count} chunks).`);
      void loadList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-index failed");
    } finally {
      setReindexing(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedNote) return;
    const deletedTitle = selectedNote.title;
    try {
      await deleteNote(selectedNote.id);
      toast.success(`Deleted "${deletedTitle}" from managed vault & vector index.`);
      setSelectedNote(null);
      router.replace("/notes");
      await loadList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const activeChunk = useMemo(() => {
    if (!selectedNote || urlChunkIdx === null) return null;
    return selectedNote.chunks.find((c) => c.chunk_index === urlChunkIdx) ?? null;
  }, [selectedNote, urlChunkIdx]);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      {/* LEFT PANE: Vault File Explorer */}
      <aside className="flex w-[272px] shrink-0 flex-col border-r border-border bg-surface/40">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Vault ({totalNotes})
          </span>
          <div className="flex items-center gap-1">
            <IngestDialog
              defaultTab="paste"
              onComplete={(created) => {
                void loadList();
                if (created) selectNote(created.id);
              }}
              trigger={
                <Button size="xs" variant="outline" title="Create new note">
                  <Plus className="h-3.5 w-3.5" />
                  New
                </Button>
              }
            />
            <IngestDialog
              defaultTab="upload"
              onComplete={() => void loadList()}
              trigger={
                <Button size="xs" variant="default" title="Import files or sync Obsidian">
                  <Upload className="h-3.5 w-3.5" />
                  Import
                </Button>
              }
            />
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="space-y-2 border-b border-border p-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter notes…"
              className="h-7.5 pl-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-1">
            {(["all", "md", "pdf", "conflict"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setQuickFilter(tab)}
                className={cn(
                  "flex-1 rounded px-1.5 py-1 text-[11px] font-medium capitalize transition-colors",
                  quickFilter === tab
                    ? "bg-primary-soft text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {tab === "conflict" ? "Conflicts" : tab}
              </button>
            ))}
          </div>

          {tags.length > 0 && (
            <Select value={selectedTag} onValueChange={setSelectedTag}>
              <SelectTrigger className="h-7.5 text-xs">
                <SelectValue placeholder="All tags" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All tags</SelectItem>
                {tags.map((t) => (
                  <SelectItem key={t.tag} value={t.tag}>
                    #{t.tag} ({t.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        {/* Scrollable Notes List */}
        <div className="themed-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
          {loadingList ? (
            <div className="space-y-2 p-2">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 w-full rounded-md" />
              ))}
            </div>
          ) : notes.length === 0 ? (
            <div className="p-4 text-center text-xs text-muted-foreground">
              No notes match the current filter.
            </div>
          ) : (
            <ul className="space-y-0.5">
              {notes.map((n) => {
                const active = selectedNote?.id === n.id || urlNoteId === n.id;
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => selectNote(n.id)}
                      className={cn(
                        "group relative flex w-full flex-col rounded-md px-2.5 py-2 text-left transition-colors",
                        active
                          ? "bg-sidebar-accent text-foreground"
                          : "text-foreground/85 hover:bg-accent/60"
                      )}
                    >
                      {active && (
                        <span className="absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-primary" />
                      )}
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[13px] font-medium">{n.title}</span>
                        <span className="flex shrink-0 items-center gap-1">
                          {n.sync_status === "conflict" && (
                            <span
                              title="Sync conflict"
                              className="h-2 w-2 rounded-full bg-warning"
                            />
                          )}
                          {n.index_status === "failed" && (
                            <span
                              title="Index error"
                              className="h-2 w-2 rounded-full bg-destructive"
                            />
                          )}
                          <FileTypeBadge type={n.file_type} />
                        </span>
                      </div>
                      <span className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
                        {n.relative_path}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* CENTER PANE: Reader / Editor */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {loadingDetail ? (
          <div className="space-y-4 p-8">
            <Skeleton className="h-7 w-72" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : !selectedNote ? (
          <div className="flex flex-1 items-center justify-center p-8">
            <EmptyState
              icon={FileText}
              title="Select or import a note"
              description="Choose a note from the left vault explorer, upload files or folders, or sync a local Obsidian vault."
              action={
                <IngestDialog
                  onComplete={(created) => {
                    void loadList();
                    if (created) selectNote(created.id);
                  }}
                  trigger={
                    <Button size="sm">
                      <Upload className="h-3.5 w-3.5" />
                      Import or Create Note
                    </Button>
                  }
                />
              }
            />
          </div>
        ) : (
          <>
            {/* Note Toolbar */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {selectedNote.relative_path}
                </span>
                <IndexStatusBadge status={selectedNote.index_status} />
                <SyncStatusBadge status={selectedNote.sync_status} />
                {isDirty && (
                  <Badge variant="warning" className="text-[10px]">
                    Unsaved
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {selectedNote.file_type !== "pdf" && (
                  <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                    {(
                      [
                        { id: "read", icon: Eye, label: "Read" },
                        { id: "split", icon: Columns2, label: "Split" },
                        { id: "edit", icon: Pencil, label: "Edit" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setViewMode(m.id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors",
                          viewMode === m.id
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <m.icon className="h-3 w-3" />
                        <span className="hidden sm:inline">{m.label}</span>
                      </button>
                    ))}
                  </div>
                )}

                {selectedNote.file_type !== "pdf" && (
                  <Button
                    size="xs"
                    disabled={!isDirty || saving}
                    onClick={() => void handleSave()}
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save
                  </Button>
                )}

                <Button
                  size="xs"
                  variant="outline"
                  disabled={reindexing}
                  onClick={handleReindex}
                  title="Force versioned re-index"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reindexing ? "animate-spin" : ""}`} />
                </Button>

                <ConfirmAction
                  title={`Delete "${selectedNote.title}"?`}
                  description="This removes the managed copy, SQLite metadata, FTS5 entry, and all ChromaDB vectors. Your original external Obsidian vault is never modified."
                  confirmLabel="Delete Note"
                  onConfirm={handleDelete}
                  trigger={
                    <Button
                      size="xs"
                      variant="outline"
                      className="text-destructive hover:text-destructive"
                      title="Delete note"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  }
                />

                <Button
                  size="xs"
                  variant={showInspector ? "secondary" : "outline"}
                  onClick={() => setShowInspector((v) => !v)}
                  title="Toggle inspector panel"
                >
                  <PanelRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            {/* Alerts: Highlighted Chunk, Parse Warnings, Sync Conflict */}
            <div className="shrink-0 space-y-1.5 px-5 pt-3 empty:hidden">
              {activeChunk && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary-soft px-3 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2 text-primary">
                    <Layers className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      Highlighting Chunk #{activeChunk.chunk_index}
                      {activeChunk.heading_path ? ` · ${activeChunk.heading_path}` : ""}
                      {activeChunk.page_number !== null
                        ? ` · Page ${activeChunk.page_number}`
                        : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => selectNote(selectedNote.id, null)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                  >
                    <X className="h-3 w-3" />
                    Clear
                  </button>
                </div>
              )}

              {selectedNote.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-semibold">Document warning:</span>{" "}
                    {selectedNote.warnings.join(" · ")}
                  </div>
                </div>
              )}

              {selectedNote.sync_status === "conflict" && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  <span>
                    Both your managed copy and the external Obsidian source changed. Run{" "}
                    <strong>Import → Local Obsidian Path</strong> to preview &amp; resolve the
                    conflict cleanly.
                  </span>
                </div>
              )}
            </div>

            {/* Reader / Split / Editor Body */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {viewMode === "read" && (
                <div className="themed-scroll h-full overflow-y-auto px-6 py-5 md:px-10">
                  <div className="mx-auto max-w-3xl">
                    <h1 className="mb-4 text-2xl font-semibold tracking-tight text-foreground">
                      {selectedNote.title}
                    </h1>
                    {selectedNote.tags.length > 0 && (
                      <div className="mb-5 flex flex-wrap gap-1.5">
                        {selectedNote.tags.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-0.5 rounded bg-surface-inset px-2 py-0.5 font-mono text-[11px] text-primary"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                    <PlatformMarkdown
                      content={selectedNote.raw_content}
                      outgoingLinks={selectedNote.outgoing_links}
                      highlightSnippet={activeChunk?.text ?? null}
                      onWikilinkClick={(title, resolvedId) => {
                        if (resolvedId) {
                          selectNote(resolvedId);
                        } else {
                          toast.info(`No note titled "${title}" found in vault yet.`);
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              {viewMode === "edit" && (
                <div className="flex h-full flex-col gap-3 p-5">
                  <Input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="h-9 text-base font-semibold"
                    placeholder="Note title"
                  />
                  <Textarea
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="themed-scroll min-h-0 flex-1 resize-none font-mono text-[13px] leading-relaxed"
                    placeholder="Write Markdown…"
                  />
                </div>
              )}

              {viewMode === "split" && (
                <div className="grid h-full grid-cols-2 divide-x divide-border">
                  <div className="flex min-h-0 flex-col gap-2.5 p-4">
                    <Input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="h-8 text-sm font-semibold"
                    />
                    <Textarea
                      value={draftContent}
                      onChange={(e) => setDraftContent(e.target.value)}
                      className="themed-scroll min-h-0 flex-1 resize-none font-mono text-xs leading-relaxed"
                    />
                  </div>
                  <div className="themed-scroll min-h-0 overflow-y-auto p-5">
                    <h1 className="mb-3 text-xl font-semibold tracking-tight">
                      {draftTitle || selectedNote.title}
                    </h1>
                    <PlatformMarkdown
                      content={draftContent}
                      outgoingLinks={selectedNote.outgoing_links}
                      onWikilinkClick={(title, resolvedId) => {
                        if (resolvedId) selectNote(resolvedId);
                        else toast.info(`Unresolved wikilink: [[${title}]]`);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* RIGHT PANE: Collapsible Note Inspector */}
      {showInspector && selectedNote && (
        <aside className="themed-scroll hidden w-[276px] shrink-0 overflow-y-auto border-l border-border bg-surface/35 p-4 lg:block">
          <div className="space-y-5 text-xs">
            {/* Metadata & Version Hashes */}
            <div>
              <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                Properties &amp; Index
              </div>
              <dl className="space-y-1.5 rounded-md border border-border bg-background p-2.5">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Words</dt>
                  <dd className="font-mono">{selectedNote.word_count.toLocaleString()}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Chunks</dt>
                  <dd className="font-mono">{selectedNote.chunk_count}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Content Hash</dt>
                  <dd className="font-mono text-[11px]">
                    {selectedNote.content_hash.slice(0, 10)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Indexed Hash</dt>
                  <dd className="font-mono text-[11px] text-success">
                    {selectedNote.indexed_hash?.slice(0, 10) ?? "none"}
                  </dd>
                </div>
                {selectedNote.source_origin_path && (
                  <div className="border-t border-border pt-1.5">
                    <dt className="text-[10.5px] text-muted-foreground">Obsidian Source</dt>
                    <dd className="mt-0.5 break-all font-mono text-[10px] text-foreground">
                      {selectedNote.source_origin_path}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Tags */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                <Hash className="h-3 w-3" />
                Tags ({selectedNote.tags.length})
              </div>
              {selectedNote.tags.length === 0 ? (
                <p className="text-muted-foreground">No tags extracted.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {selectedNote.tags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectedTag(t)}
                      className="rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-primary hover:border-primary/40"
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Backlinks */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                <ArrowDownLeft className="h-3 w-3" />
                Backlinks ({selectedNote.backlinks.length})
              </div>
              {selectedNote.backlinks.length === 0 ? (
                <p className="text-muted-foreground">No incoming [[wikilinks]].</p>
              ) : (
                <ul className="space-y-1">
                  {selectedNote.backlinks.map((b) => (
                    <li key={b.note_id}>
                      <button
                        type="button"
                        onClick={() => selectNote(b.note_id)}
                        className="w-full truncate rounded border border-border bg-background px-2.5 py-1.5 text-left font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                      >
                        {b.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Outgoing Links */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                <ArrowUpRight className="h-3 w-3" />
                Outgoing Links ({selectedNote.outgoing_links.length})
              </div>
              {selectedNote.outgoing_links.length === 0 ? (
                <p className="text-muted-foreground">No outgoing [[wikilinks]].</p>
              ) : (
                <ul className="space-y-1">
                  {selectedNote.outgoing_links.map((link, idx) => (
                    <li key={`${link.target_title}-${idx}`}>
                      <button
                        type="button"
                        disabled={!link.resolved_note_id}
                        onClick={() => {
                          if (link.resolved_note_id) selectNote(link.resolved_note_id);
                        }}
                        className={cn(
                          "w-full truncate rounded border border-border bg-background px-2.5 py-1.5 text-left transition-colors",
                          link.resolved_note_id
                            ? "font-medium text-primary hover:border-primary/40"
                            : "cursor-default text-muted-foreground opacity-70"
                        )}
                      >
                        [[{link.alias || link.target_title}]]
                        {!link.resolved_note_id && " (unresolved)"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Indexed Chunks */}
            <div>
              <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                <Layers className="h-3 w-3" />
                Indexed Chunks ({selectedNote.chunks.length})
              </div>
              <div className="space-y-1.5">
                {selectedNote.chunks.map((c) => {
                  const isActiveChunk = urlChunkIdx === c.chunk_index;
                  return (
                    <button
                      key={c.chunk_id}
                      type="button"
                      onClick={() => selectNote(selectedNote.id, c.chunk_index)}
                      className={cn(
                        "w-full rounded border p-2 text-left transition-colors",
                        isActiveChunk
                          ? "border-primary bg-primary-soft/60"
                          : "border-border bg-background hover:border-border-strong"
                      )}
                    >
                      <div className="flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
                        <span>Chunk #{c.chunk_index}</span>
                        <span>
                          {c.page_number !== null
                            ? `p.${c.page_number}`
                            : `${c.text.length} ch`}
                        </span>
                      </div>
                      {c.heading_path && (
                        <div className="mt-0.5 truncate text-[11px] font-medium text-primary">
                          {c.heading_path}
                        </div>
                      )}
                      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                        {c.text}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

export default function NotesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <NotesWorkspaceInner />
    </Suspense>
  );
}
