"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import DOMPurify from "dompurify";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Columns2,
  Eye,
  FileSearch,
  FileText,
  GitBranch,
  Hash,
  Layers,
  Loader2,
  MessageSquareText,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  FileTypeBadge,
  IndexStatusBadge,
  ProviderBadge,
  SyncStatusBadge,
} from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { IngestDialog } from "@/components/secondbrain/ingest-tabs";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState } from "@/components/secondbrain/primitives";
import { SearchComparePanel } from "@/components/secondbrain/search-compare-panel";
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
  explainConnection,
  getNoteDetail,
  keywordSearch,
  listConnections,
  listNotes,
  listTags,
  reindexNote,
  semanticSearch,
  updateNote,
  type ConnectionItem,
  type NoteDetail,
  type NoteSummary,
  type SearchEngineResult,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type ViewMode = "read" | "edit" | "split";
type LeftPaneTab = "files" | "search";
type QuickSearchEngine = "semantic" | "keyword";

function WorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlNoteId = searchParams.get("note");
  const urlChunkParam = searchParams.get("chunk");
  const urlCompare = searchParams.get("compare") === "1";
  const urlQuery = searchParams.get("q") ?? "";
  const urlChunkIdx =
    urlChunkParam !== null && !Number.isNaN(Number(urlChunkParam))
      ? Number(urlChunkParam)
      : null;

  // Vault explorer state
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [totalNotes, setTotalNotes] = useState(0);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftPaneTab>(urlQuery ? "search" : "files");

  const [filterQuery, setFilterQuery] = useState("");
  const debouncedFilterQuery = useDebounce(filterQuery, 200);
  const [selectedTag, setSelectedTag] = useState<string>("__all__");
  const [quickFilter, setQuickFilter] = useState<"all" | "md" | "pdf" | "conflict">("all");

  // Left-pane inline search + center-pane compare toggle
  const [searchQuery, setSearchQuery] = useState(urlQuery);
  const debouncedSearchQuery = useDebounce(searchQuery, 260);
  const [searchEngine, setSearchEngine] = useState<QuickSearchEngine>("semantic");
  const [searchTag, setSearchTag] = useState<string>("__all__");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchEngineResult | null>(null);
  const [compareOpen, setCompareOpen] = useState(urlCompare);

  // Active note detail & editor state
  const [selectedNote, setSelectedNote] = useState<NoteDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("read");
  const [showInspector, setShowInspector] = useState(true);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  // Contextual related notes (FR-10 / FR-11 in inspector)
  const [relatedConnections, setRelatedConnections] = useState<ConnectionItem[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [explainingConnId, setExplainingConnId] = useState<string | null>(null);

  // Listen for command palette / global Compare Search trigger
  useEffect(() => {
    const onOpenCompare = () => {
      setLeftTab("search");
      setCompareOpen(true);
    };
    window.addEventListener("secondbrain:open-search-compare", onOpenCompare);
    return () => window.removeEventListener("secondbrain:open-search-compare", onOpenCompare);
  }, []);

  useEffect(() => {
    if (urlCompare) {
      setCompareOpen(true);
      setLeftTab("search");
    }
  }, [urlCompare]);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const [notesRes, tagsRes] = await Promise.all([
        listNotes({
          q: debouncedFilterQuery || undefined,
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
  }, [debouncedFilterQuery, selectedTag, quickFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Execute left-pane search when Search tab is active and query changes
  const runQuickSearch = useCallback(
    async (raw: string, engine: QuickSearchEngine, tagFilter: string) => {
      const cleaned = raw.trim();
      if (!cleaned) {
        setSearchResult(null);
        return;
      }
      setSearching(true);
      try {
        const payload = {
          query: cleaned,
          top_k: 12,
          tag: tagFilter === "__all__" ? null : tagFilter,
        };
        const res =
          engine === "semantic"
            ? await semanticSearch(payload)
            : await keywordSearch(payload);
        setSearchResult(res);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Search failed");
      } finally {
        setSearching(false);
      }
    },
    []
  );

  useEffect(() => {
    if (leftTab !== "search") return;
    if (debouncedSearchQuery.trim().length < 2) {
      if (!debouncedSearchQuery.trim()) setSearchResult(null);
      return;
    }
    void runQuickSearch(debouncedSearchQuery, searchEngine, searchTag);
  }, [leftTab, debouncedSearchQuery, searchEngine, searchTag, runQuickSearch]);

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

  // Auto-select the first available note only when no ?note= and not opening Compare directly.
  useEffect(() => {
    if (!urlNoteId && !urlCompare && notes.length > 0) {
      router.replace(`/?note=${encodeURIComponent(notes[0].id)}`);
    }
  }, [urlNoteId, urlCompare, notes, router]);

  // Load contextual Related Notes (FR-10/FR-11) whenever active note ID changes.
  const activeNoteId = selectedNote?.id ?? null;
  useEffect(() => {
    if (!activeNoteId) {
      setRelatedConnections([]);
      return;
    }
    let cancelled = false;
    setLoadingRelated(true);
    listConnections({
      threshold: 0.35,
      hidden_only: false,
      recompute: false,
      limit: 100,
    })
      .then((res) => {
        if (cancelled) return;
        const matching = res.items
          .filter(
            (c) => c.note_a.id === activeNoteId || c.note_b.id === activeNoteId
          )
          .sort((a, b) => b.similarity - a.similarity)
          .slice(0, 5);
        setRelatedConnections(matching);
      })
      .catch(() => {
        if (!cancelled) setRelatedConnections([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingRelated(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeNoteId]);

  const selectNote = (noteId: string, chunkIdx?: number | null) => {
    setCompareOpen(false);
    const sp = new URLSearchParams();
    sp.set("note", noteId);
    if (chunkIdx !== undefined && chunkIdx !== null) {
      sp.set("chunk", String(chunkIdx));
    }
    const targetUrl = `/?${sp.toString()}`;
    if (noteId === urlNoteId && (chunkIdx ?? null) === urlChunkIdx && !urlCompare) {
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
        if (!compareOpen && selectedNote && isDirty && selectedNote.file_type !== "pdf") {
          e.preventDefault();
          void handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compareOpen, selectedNote, isDirty, handleSave]);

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
      router.replace("/");
      await loadList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleExplainRelated = async (conn: ConnectionItem) => {
    setExplainingConnId(conn.id);
    try {
      const updated = await explainConnection(conn.id, Boolean(conn.explanation));
      setRelatedConnections((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      toast.success(
        updated.cached
          ? "Loaded cached bridge explanation."
          : `Explained via ${updated.explanation_provider}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Explanation failed");
    } finally {
      setExplainingConnId(null);
    }
  };

  const activeChunk = useMemo(() => {
    if (!selectedNote || urlChunkIdx === null) return null;
    return selectedNote.chunks.find((c) => c.chunk_index === urlChunkIdx) ?? null;
  }, [selectedNote, urlChunkIdx]);

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      {/* LEFT PANE: Unified Vault Explorer & Quick Semantic/Keyword Search */}
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-border bg-surface/40">
        {/* Top Vault Actions + Segmented Mode Toggle */}
        <div className="space-y-2 border-b border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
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

          <div className="grid grid-cols-2 rounded-md border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setLeftTab("files")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11.5px] font-medium transition-colors",
                leftTab === "files"
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <FileText className="h-3 w-3" />
              Files
            </button>
            <button
              type="button"
              onClick={() => setLeftTab("search")}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded px-2 py-1 text-[11.5px] font-medium transition-colors",
                leftTab === "search"
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Search className="h-3 w-3" />
              Search
            </button>
          </div>
        </div>

        {leftTab === "files" ? (
          <>
            {/* Files Filter Controls */}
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
                    const active = !compareOpen && (selectedNote?.id === n.id || urlNoteId === n.id);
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
          </>
        ) : (
          <>
            {/* Quick Semantic / Keyword Search Controls */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runQuickSearch(searchQuery, searchEngine, searchTag);
              }}
              className="space-y-2 border-b border-border p-2.5"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Semantic or keyword query…"
                  className="h-7.5 pr-7 pl-8 text-xs"
                  autoFocus
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setSearchResult(null);
                    }}
                    className="absolute top-2 right-2 text-muted-foreground hover:text-foreground"
                    title="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "semantic", label: "Semantic AI", icon: Sparkles },
                    { id: "keyword", label: "Keyword FTS5", icon: FileSearch },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSearchEngine(mode.id)}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors",
                      searchEngine === mode.id
                        ? "bg-primary-soft text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    <mode.icon className="h-3 w-3" />
                    {mode.label}
                  </button>
                ))}
              </div>

              {tags.length > 0 && (
                <Select value={searchTag} onValueChange={setSearchTag}>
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

              <Button
                type="button"
                size="xs"
                variant={compareOpen ? "default" : "outline"}
                className="w-full"
                onClick={() => setCompareOpen((v) => !v)}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                {compareOpen ? "Exit Side-by-Side Compare" : "Side-by-Side Compare (FTS5)"}
              </Button>
            </form>

            {/* Inline Search Results */}
            <div className="themed-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
              {searching ? (
                <div className="space-y-2 p-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-md" />
                  ))}
                </div>
              ) : !searchResult ? (
                <div className="p-4 text-center text-xs text-muted-foreground">
                  Search by meaning or exact phrase. Click any match to open &amp; highlight the
                  source chunk.
                </div>
              ) : searchResult.hits.length === 0 ? (
                <div className="p-4 text-center text-xs text-muted-foreground">
                  No {searchEngine} hits for &ldquo;{searchResult.query}&rdquo;.
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-2 py-1 font-mono text-[10px] text-muted-foreground">
                    <span>{searchResult.hits.length} matches</span>
                    <span>{searchResult.latency_ms.toFixed(1)} ms</span>
                  </div>
                  {searchResult.hits.map((hit, idx) => (
                    <button
                      key={`${hit.note_id}-${hit.chunk_index ?? idx}`}
                      type="button"
                      onClick={() => selectNote(hit.note_id, hit.chunk_index)}
                      className="block w-full rounded-md border border-transparent px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-background"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[12.5px] font-medium text-foreground">
                          {hit.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-primary">
                          {searchEngine === "semantic"
                            ? `${Math.max(0, Math.min(100, Math.round(hit.score * 100)))}%`
                            : `#${idx + 1}`}
                        </span>
                      </div>
                      {hit.heading_path && (
                        <div className="mt-0.5 truncate font-mono text-[10px] text-primary/80">
                          {hit.heading_path}
                        </div>
                      )}
                      {searchEngine === "keyword" ? (
                        <p
                          className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground [&_mark]:rounded [&_mark]:bg-warning/25 [&_mark]:px-0.5 [&_mark]:text-foreground"
                          dangerouslySetInnerHTML={{
                            __html: DOMPurify.sanitize(hit.snippet, { ALLOWED_TAGS: ["mark"] }),
                          }}
                        />
                      ) : (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {hit.snippet}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {/* CENTER PANE: Side-by-Side Search Compare OR Note Reader / Editor */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {compareOpen ? (
          <SearchComparePanel
            initialQuery={searchQuery}
            tags={tags}
            onOpenNote={(nid, cidx) => selectNote(nid, cidx)}
            onClose={() => {
              setCompareOpen(false);
              if (urlCompare) {
                const sp = new URLSearchParams();
                if (selectedNote?.id) sp.set("note", selectedNote.id);
                const qs = sp.toString();
                router.replace(qs ? `/?${qs}` : "/");
              }
            }}
          />
        ) : loadingDetail ? (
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
              description="Choose a note from the left vault explorer, upload Markdown/PDF/TXT files, or safely sync a local Obsidian vault."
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

                <Button
                  size="xs"
                  variant="outline"
                  asChild
                  title="Ask AI grounded specifically in this note"
                >
                  <Link href={`/ask?note=${encodeURIComponent(selectedNote.id)}`}>
                    <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">Ask AI</span>
                  </Link>
                </Button>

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

      {/* RIGHT PANE: Collapsible Note Inspector with Contextual Related Notes */}
      {showInspector && selectedNote && !compareOpen && (
        <aside className="themed-scroll hidden w-[292px] shrink-0 overflow-y-auto border-l border-border bg-surface/35 p-4 lg:block">
          <div className="space-y-5 text-xs">
            {/* Contextual Related Notes (FR-10 / FR-11) */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                  <GitBranch className="h-3 w-3" />
                  Related Notes ({relatedConnections.length})
                </span>
                <Link
                  href="/discover?tab=connections"
                  className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-primary hover:underline"
                >
                  All
                  <ArrowUpRight className="h-2.5 w-2.5" />
                </Link>
              </div>
              {loadingRelated ? (
                <div className="space-y-1.5">
                  <Skeleton className="h-12 w-full rounded-md" />
                  <Skeleton className="h-12 w-full rounded-md" />
                </div>
              ) : relatedConnections.length === 0 ? (
                <p className="text-muted-foreground">
                  No semantic neighbors above 35% yet.{" "}
                  <Link href="/discover?tab=connections" className="text-primary hover:underline">
                    Compute in Discover
                  </Link>
                </p>
              ) : (
                <div className="space-y-2">
                  {relatedConnections.map((conn) => {
                    const other =
                      conn.note_a.id === selectedNote.id ? conn.note_b : conn.note_a;
                    const busy = explainingConnId === conn.id;
                    return (
                      <div
                        key={conn.id}
                        className="rounded-md border border-border bg-background p-2.5"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => selectNote(other.id)}
                            className="min-w-0 flex-1 truncate text-left font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {other.title}
                          </button>
                          <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                            {Math.round(conn.similarity * 100)}%
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1.5">
                          <Badge
                            variant={conn.has_wikilink ? "secondary" : "warning"}
                            className="h-4 px-1.5 text-[9.5px]"
                          >
                            {conn.has_wikilink ? "Wikilinked" : "Hidden Link"}
                          </Badge>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleExplainRelated(conn)}
                            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-primary hover:underline disabled:opacity-50"
                          >
                            {busy ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-2.5 w-2.5" />
                            )}
                            {conn.explanation ? "Re-explain" : "Explain"}
                          </button>
                        </div>

                        {conn.explanation && (
                          <div className="mt-2 border-t border-border/70 pt-2 text-[11px] leading-relaxed text-muted-foreground">
                            <p>{conn.explanation}</p>
                            {conn.explanation_provider && (
                              <div className="mt-1.5">
                                <ProviderBadge
                                  provider={conn.explanation_provider}
                                  model={conn.explanation_model ?? "unknown"}
                                  isLocalOnly={conn.explanation_is_local}
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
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
                      onClick={() => {
                        setLeftTab("files");
                        setSelectedTag(t);
                      }}
                      className="rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-primary hover:border-primary/40"
                    >
                      #{t}
                    </button>
                  ))}
                </div>
              )}
            </div>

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

export default function WorkspacePage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <WorkspaceInner />
    </Suspense>
  );
}
