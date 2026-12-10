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
  Check,
  CheckSquare,
  Columns2,
  Eye,
  FileSearch,
  FileText,
  GitBranch,
  Hash,
  Layers,
  Loader2,
  MessageSquareText,
  MoreHorizontal,
  PanelLeft,
  PanelRight,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  IndexStatusBadge,
  ProviderBadge,
  SyncStatusBadge,
} from "@/components/secondbrain/badges";
import { IngestDialog } from "@/components/secondbrain/ingest-tabs";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState } from "@/components/secondbrain/primitives";
import { SearchComparePanel } from "@/components/secondbrain/search-compare-panel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
type SearchMode = "filter" | "semantic" | "keyword";
type InspectorTab = "links" | "details";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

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

  // Vault explorer & unified search state
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [totalNotes, setTotalNotes] = useState(0);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [queryInput, setQueryInput] = useState(urlQuery);
  const debouncedQuery = useDebounce(queryInput, 220);
  const [searchMode, setSearchMode] = useState<SearchMode>(urlQuery ? "semantic" : "filter");
  const [selectedTag, setSelectedTag] = useState<string>("__all__");
  const [quickFilter, setQuickFilter] = useState<"all" | "md" | "pdf" | "conflict">("all");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchEngineResult | null>(null);
  const [compareOpen, setCompareOpen] = useState(urlCompare);

  // Calm 2-pane default: Left Vault open, Right Inspector closed by default
  const [showVaultPane, setShowVaultPaneState] = useState(true);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("links");

  // Active note detail & editor state
  const [selectedNote, setSelectedNote] = useState<NoteDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("read");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Vault list CRUD & multi-select state
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(() => new Set());
  const [bulkActionRunning, setBulkActionRunning] = useState<null | "delete" | "reindex">(null);
  const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<NoteSummary | null>(null);
  const [renameInput, setRenameInput] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [rowDeleteTarget, setRowDeleteTarget] = useState<NoteSummary | null>(null);
  const [rowDeleting, setRowDeleting] = useState(false);

  // Contextual related notes (FR-10 / FR-11)
  const [relatedConnections, setRelatedConnections] = useState<ConnectionItem[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);
  const [explainingConnId, setExplainingConnId] = useState<string | null>(null);

  // Hydrate persisted Left Vault collapse preference
  useEffect(() => {
    const savedVault = localStorage.getItem("secondbrain_vault_pane_open");
    if (savedVault === "false") setShowVaultPaneState(false);
  }, []);

  const setShowVaultPane = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setShowVaultPaneState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      if (typeof window !== "undefined") {
        localStorage.setItem("secondbrain_vault_pane_open", String(value));
      }
      return value;
    });
  }, []);

  // Listen for command palette Compare Search trigger
  useEffect(() => {
    const onOpenCompare = () => {
      setCompareOpen(true);
    };
    window.addEventListener("secondbrain:open-search-compare", onOpenCompare);
    return () => window.removeEventListener("secondbrain:open-search-compare", onOpenCompare);
  }, []);

  useEffect(() => {
    if (urlCompare) {
      setCompareOpen(true);
    }
  }, [urlCompare]);

  // Workspace pane shortcuts: Cmd/Ctrl+\ (Left Vault), Cmd/Ctrl+I (Right Inspector)
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key === "\\") {
        e.preventDefault();
        setShowVaultPane((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === "i" && !isTypingTarget(e.target)) {
        e.preventDefault();
        setShowInspector((v) => !v);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [setShowVaultPane]);

  const filterTextForList = searchMode === "filter" ? debouncedQuery : "";

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const [notesRes, tagsRes] = await Promise.all([
        listNotes({
          q: filterTextForList || undefined,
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
  }, [filterTextForList, selectedTag, quickFilter]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Execute inline AI Semantic or Keyword FTS5 search when those modes are active
  const runInlineSearch = useCallback(
    async (raw: string, engine: "semantic" | "keyword", tagFilter: string) => {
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
    if (searchMode === "filter") {
      setSearchResult(null);
      return;
    }
    if (debouncedQuery.trim().length < 2) {
      if (!debouncedQuery.trim()) setSearchResult(null);
      return;
    }
    void runInlineSearch(debouncedQuery, searchMode, selectedTag);
  }, [searchMode, debouncedQuery, selectedTag, runInlineSearch]);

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

  const handleConfirmDelete = async () => {
    if (!selectedNote) return;
    const deletedTitle = selectedNote.title;
    setDeleting(true);
    try {
      await deleteNote(selectedNote.id);
      toast.success(`Deleted "${deletedTitle}" from managed vault & vector index.`);
      setDeleteDialogOpen(false);
      setSelectedNote(null);
      router.replace("/");
      await loadList();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  const toggleMultiSelectMode = () => {
    setMultiSelectMode((prev) => {
      if (prev) setSelectedNoteIds(new Set());
      return !prev;
    });
  };

  const toggleSelectNoteId = (noteId: string) => {
    setSelectedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (notes.length === 0) return;
    setSelectedNoteIds((prev) => {
      const allSelected = notes.every((n) => prev.has(n.id));
      if (allSelected) return new Set();
      return new Set(notes.map((n) => n.id));
    });
  };

  const handleBulkReindex = async () => {
    const ids = Array.from(selectedNoteIds);
    if (ids.length === 0) return;
    setBulkActionRunning("reindex");
    let ok = 0;
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          const updated = await reindexNote(id);
          if (selectedNote?.id === id) setSelectedNote(updated);
          ok += 1;
        } catch {
          failed += 1;
        }
      }
      await loadList();
      if (failed === 0) {
        toast.success(`Re-indexed ${ok} note${ok === 1 ? "" : "s"}.`);
      } else {
        toast.warning(`Re-indexed ${ok} note(s); ${failed} failed.`);
      }
    } finally {
      setBulkActionRunning(null);
    }
  };

  const handleConfirmBulkDelete = async () => {
    const ids = Array.from(selectedNoteIds);
    if (ids.length === 0) return;
    setBulkActionRunning("delete");
    let ok = 0;
    let failed = 0;
    try {
      for (const id of ids) {
        try {
          await deleteNote(id);
          ok += 1;
        } catch {
          failed += 1;
        }
      }
      if (selectedNote && selectedNoteIds.has(selectedNote.id)) {
        setSelectedNote(null);
        router.replace("/", { scroll: false });
      }
      setSelectedNoteIds(new Set());
      setBulkDeleteDialogOpen(false);
      setMultiSelectMode(false);
      await loadList();
      if (failed === 0) {
        toast.success(`Deleted ${ok} note${ok === 1 ? "" : "s"}.`);
      } else {
        toast.warning(`Deleted ${ok} note(s); ${failed} failed.`);
      }
    } finally {
      setBulkActionRunning(null);
    }
  };

  const openRenameDialog = (note: NoteSummary) => {
    setRenameTarget(note);
    setRenameInput(note.title);
  };

  const handleConfirmRename = async () => {
    if (!renameTarget) return;
    const nextTitle = renameInput.trim();
    if (!nextTitle) {
      toast.error("Title cannot be empty.");
      return;
    }
    setRenaming(true);
    try {
      const content =
        selectedNote?.id === renameTarget.id
          ? selectedNote.raw_content
          : (await getNoteDetail(renameTarget.id)).raw_content;
      const updated = await updateNote(renameTarget.id, {
        title: nextTitle,
        content,
      });
      if (selectedNote?.id === updated.id) {
        setSelectedNote(updated);
        setDraftTitle(updated.title);
      }
      setRenameTarget(null);
      await loadList();
      toast.success(`Renamed to "${updated.title}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rename failed");
    } finally {
      setRenaming(false);
    }
  };

  const handleRowReindex = async (note: NoteSummary) => {
    try {
      const updated = await reindexNote(note.id);
      if (selectedNote?.id === updated.id) setSelectedNote(updated);
      await loadList();
      toast.success(`Re-indexed "${updated.title}" (${updated.chunk_count} chunks).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-index failed");
    }
  };

  const handleConfirmRowDelete = async () => {
    if (!rowDeleteTarget) return;
    const target = rowDeleteTarget;
    setRowDeleting(true);
    try {
      await deleteNote(target.id);
      if (selectedNote?.id === target.id) {
        setSelectedNote(null);
        router.replace("/", { scroll: false });
      }
      setSelectedNoteIds((prev) => {
        if (!prev.has(target.id)) return prev;
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      setRowDeleteTarget(null);
      await loadList();
      toast.success(`Deleted "${target.title}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setRowDeleting(false);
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

  const hasActiveFilter = quickFilter !== "all" || selectedTag !== "__all__";
  const showModeStrip = queryInput.trim().length > 0 || searchMode !== "filter";

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden">
      {/* LEFT PANE: Collapsible, Calm Vault Explorer + Unified Search */}
      {showVaultPane && (
        <aside className="flex w-[248px] shrink-0 flex-col border-r border-border bg-surface/35">
          {/* Row 1: Aligned 44px Vault Header */}
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
              <span>Notes</span>
              <span className="font-mono text-[11px] text-muted-foreground">{totalNotes}</span>
            </span>

            <div className="flex items-center gap-0.5">
              <IngestDialog
                defaultTab="paste"
                onComplete={(created) => {
                  void loadList();
                  if (created) selectNote(created.id);
                }}
                trigger={
                  <button
                    type="button"
                    title="New note"
                    aria-label="Create new note"
                    className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                }
              />

              <IngestDialog
                defaultTab="upload"
                onComplete={() => void loadList()}
                trigger={
                  <button
                    type="button"
                    title="Import files or sync Obsidian vault"
                    aria-label="Import files or sync Obsidian vault"
                    className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Upload className="h-3.5 w-3.5" />
                  </button>
                }
              />

              <button
                type="button"
                onClick={toggleMultiSelectMode}
                title={multiSelectMode ? "Exit multi-select" : "Select multiple notes"}
                aria-label="Toggle multi-select"
                className={cn(
                  "grid h-7 w-7 place-items-center rounded-md transition-colors hover:bg-accent hover:text-foreground",
                  multiSelectMode ? "bg-primary-soft text-primary" : "text-muted-foreground"
                )}
              >
                <CheckSquare className="h-3.5 w-3.5" />
              </button>

              {/* Compact Filter Popover (replaces 2 permanent filter rows) */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    title="Filter notes by type or tag"
                    aria-label="Filter notes"
                    className={cn(
                      "relative grid h-7 w-7 place-items-center rounded-md transition-colors hover:bg-accent hover:text-foreground",
                      hasActiveFilter ? "text-primary" : "text-muted-foreground"
                    )}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    {hasActiveFilter && (
                      <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-60 space-y-3 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Filter Vault</span>
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickFilter("all");
                          setSelectedTag("__all__");
                        }}
                        className="text-[11px] text-primary hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] text-muted-foreground">Type / Status</span>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { id: "all", label: "All notes" },
                          { id: "md", label: "Markdown" },
                          { id: "pdf", label: "PDF" },
                          { id: "conflict", label: "Conflicts" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setQuickFilter(opt.id)}
                          className={cn(
                            "rounded border px-2 py-1 text-left text-[11px] font-medium transition-colors",
                            quickFilter === opt.id
                              ? "border-primary/40 bg-primary-soft text-primary"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {tags.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-muted-foreground">Tag</span>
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
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>
          </div>

          {/* Row 2: Single Unified Search / Filter Bar + Compare Action */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (searchMode === "semantic" || searchMode === "keyword") {
                void runInlineSearch(queryInput, searchMode, selectedTag);
              }
            }}
            className="space-y-1.5 border-b border-border/70 p-2"
          >
            <div className="flex items-center gap-1">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="Filter or search…"
                  className="h-7.5 bg-background pr-6 pl-7.5 text-xs"
                />
                {queryInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setQueryInput("");
                      setSearchResult(null);
                      setSearchMode("filter");
                    }}
                    aria-label="Clear search"
                    className="absolute top-2 right-1.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setCompareOpen((v) => !v)}
                title={
                  compareOpen
                    ? "Return to note"
                    : "Compare Search (AI vs. Exact Match)"
                }
                aria-label="Compare Search"
                className={cn(
                  "grid h-7.5 w-7.5 shrink-0 place-items-center rounded-md border transition-colors",
                  compareOpen
                    ? "border-primary/40 bg-primary-soft text-primary"
                    : "border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground"
                )}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Progressive-disclosure Search Mode Selector (only shown when searching) */}
            {showModeStrip && (
              <div className="grid grid-cols-3 gap-0.5 rounded-md border border-border bg-background p-0.5">
                {(
                  [
                    { id: "filter", label: "Filter", icon: FileText },
                    { id: "semantic", label: "Meaning", icon: Sparkles },
                    { id: "keyword", label: "Exact", icon: FileSearch },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSearchMode(m.id)}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
                      searchMode === m.id
                        ? "bg-primary-soft text-primary"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <m.icon className="h-2.5 w-2.5" />
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            {/* Active Filter Chips (only shown when non-default) */}
            {hasActiveFilter && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                {quickFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setQuickFilter("all")}
                    className="inline-flex items-center gap-1 rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/15"
                  >
                    {quickFilter === "conflict" ? "Conflicts" : quickFilter.toUpperCase()}
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
                {selectedTag !== "__all__" && (
                  <button
                    type="button"
                    onClick={() => setSelectedTag("__all__")}
                    className="inline-flex items-center gap-1 rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary hover:bg-primary/15"
                  >
                    #{selectedTag}
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            )}
          </form>

          {/* Multi-select Bulk Action Bar */}
          {multiSelectMode && (
            <div className="flex items-center justify-between gap-1 border-b border-border/70 bg-primary-soft/40 px-2 py-1.5 text-[11px]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  className="rounded border border-border bg-background px-1.5 py-0.5 font-medium text-foreground hover:bg-accent"
                >
                  {notes.length > 0 && notes.every((n) => selectedNoteIds.has(n.id))
                    ? "Clear"
                    : "All"}
                </button>
                <span className="font-mono text-muted-foreground">
                  {selectedNoteIds.size} selected
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Re-index selected"
                  aria-label="Re-index selected"
                  disabled={selectedNoteIds.size === 0 || bulkActionRunning !== null}
                  onClick={() => void handleBulkReindex()}
                  className="grid h-6 w-6 place-items-center rounded border border-border bg-background text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                >
                  <RefreshCw
                    className={cn(
                      "h-3 w-3",
                      bulkActionRunning === "reindex" && "animate-spin"
                    )}
                  />
                </button>
                <button
                  type="button"
                  title="Delete selected"
                  aria-label="Delete selected"
                  disabled={selectedNoteIds.size === 0 || bulkActionRunning !== null}
                  onClick={() => setBulkDeleteDialogOpen(true)}
                  className="grid h-6 w-6 place-items-center rounded border border-destructive/30 bg-background text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Done selecting"
                  aria-label="Done selecting"
                  onClick={toggleMultiSelectMode}
                  className="grid h-6 w-6 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {/* Scrollable Vault List OR Inline AI/FTS5 Search Results */}
          <div className="themed-scroll min-h-0 flex-1 overflow-y-auto p-1.5">
            {searchMode === "filter" ? (
              loadingList ? (
                <div className="space-y-1.5 p-1.5">
                  {Array.from({ length: 7 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-8 w-full rounded-md" />
                  ))}
                </div>
              ) : notes.length === 0 ? (
                <div className="p-4 text-center text-xs text-muted-foreground">
                  No notes match.
                </div>
              ) : (
                <ul className="space-y-0.5">
                  {notes.map((n) => {
                    const active =
                      !compareOpen && (selectedNote?.id === n.id || urlNoteId === n.id);
                    const checked = selectedNoteIds.has(n.id);
                    return (
                      <li key={n.id} className="group/row relative flex items-center">
                        <button
                          type="button"
                          title={n.relative_path}
                          onClick={() => {
                            if (multiSelectMode) {
                              toggleSelectNoteId(n.id);
                            } else {
                              selectNote(n.id);
                            }
                          }}
                          className={cn(
                            "relative flex h-8.5 w-full items-center gap-2 rounded-md px-2.5 text-left transition-colors",
                            !multiSelectMode && "pr-8",
                            multiSelectMode && checked
                              ? "bg-primary-soft/70 font-medium text-foreground"
                              : active
                                ? "bg-sidebar-accent font-medium text-foreground"
                                : "text-foreground/80 hover:bg-accent/55 hover:text-foreground"
                          )}
                        >
                          {!multiSelectMode && active && (
                            <span className="absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-primary" />
                          )}
                          {multiSelectMode && (
                            <span className="shrink-0 text-primary">
                              {checked ? (
                                <CheckSquare className="h-3.5 w-3.5" />
                              ) : (
                                <Square className="h-3.5 w-3.5 text-muted-foreground" />
                              )}
                            </span>
                          )}
                          <span className="min-w-0 flex-1 truncate text-[13px]">{n.title}</span>
                          {n.sync_status === "conflict" && (
                            <span
                              title="Sync conflict"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning"
                            />
                          )}
                          {n.index_status === "failed" && (
                            <span
                              title="Index error"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive"
                            />
                          )}
                          {n.file_type === "pdf" && (
                            <span className="shrink-0 font-mono text-[9.5px] font-medium uppercase text-muted-foreground/75">
                              PDF
                            </span>
                          )}
                        </button>

                        {!multiSelectMode && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-label={`Actions for ${n.title}`}
                                className="absolute right-1 grid h-6 w-6 place-items-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100"
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              <DropdownMenuItem onClick={() => selectNote(n.id)}>
                                <Eye className="mr-2 h-3.5 w-3.5" />
                                <span>Open</span>
                              </DropdownMenuItem>
                              {n.file_type !== "pdf" && (
                                <>
                                  <DropdownMenuItem
                                    onClick={() => {
                                      selectNote(n.id);
                                      setViewMode("edit");
                                    }}
                                  >
                                    <Pencil className="mr-2 h-3.5 w-3.5" />
                                    <span>Edit</span>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => openRenameDialog(n)}>
                                    <FileText className="mr-2 h-3.5 w-3.5" />
                                    <span>Rename…</span>
                                  </DropdownMenuItem>
                                </>
                              )}
                              <DropdownMenuItem onClick={() => void handleRowReindex(n)}>
                                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                                <span>Refresh AI Index</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setMultiSelectMode(true);
                                  setSelectedNoteIds(new Set([n.id]));
                                }}
                              >
                                <CheckSquare className="mr-2 h-3.5 w-3.5" />
                                <span>Select</span>
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setRowDeleteTarget(n)}
                                className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" />
                                <span>Delete…</span>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )
            ) : searching ? (
              <div className="space-y-2 p-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-14 w-full rounded-md" />
                ))}
              </div>
            ) : !searchResult ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Type 2+ characters to search by{" "}
                {searchMode === "semantic" ? "meaning" : "exact words"}.
              </div>
            ) : searchResult.hits.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                No {searchMode} hits for &ldquo;{searchResult.query}&rdquo;.
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center justify-between px-2 py-1 font-mono text-[10px] text-muted-foreground">
                  <span>{searchResult.hits.length} hits</span>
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
                        {searchMode === "semantic"
                          ? `${Math.max(0, Math.min(100, Math.round(hit.score * 100)))}%`
                          : `#${idx + 1}`}
                      </span>
                    </div>
                    {hit.heading_path && (
                      <div className="mt-0.5 truncate font-mono text-[10px] text-primary/80">
                        {hit.heading_path}
                      </div>
                    )}
                    {searchMode === "keyword" ? (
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
        </aside>
      )}

      {/* CENTER PANE: Side-by-Side Search Compare OR Calm Editorial Note Canvas */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {compareOpen ? (
          <SearchComparePanel
            initialQuery={queryInput}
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
          <div className="mx-auto w-full max-w-[740px] space-y-4 px-8 py-10">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : !selectedNote ? (
          <div className="flex flex-1 flex-col">
            {!showVaultPane && (
              <div className="flex h-11 shrink-0 items-center border-b border-border px-4">
                <button
                  type="button"
                  onClick={() => setShowVaultPane(true)}
                  title="Show notes list (⌘\)"
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                  Notes
                </button>
              </div>
            )}
            <div className="flex flex-1 items-center justify-center p-8">
              <EmptyState
                icon={FileText}
                title="Select or import a note"
                description="Choose a note from your vault, upload Markdown/PDF/TXT files, or safely sync a local Obsidian folder."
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
          </div>
        ) : (
          <>
            {/* Editorial Minimal 44px Note Toolbar */}
            <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border px-4">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowVaultPane((v) => !v)}
                  title={showVaultPane ? "Hide notes list (⌘\\)" : "Show notes list (⌘\\)"}
                  aria-label="Toggle notes list"
                  className={cn(
                    "grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors hover:bg-accent hover:text-foreground",
                    showVaultPane ? "text-muted-foreground" : "bg-accent/70 text-foreground"
                  )}
                >
                  <PanelLeft className="h-3.5 w-3.5" />
                </button>

                <span
                  title={selectedNote.relative_path}
                  className="truncate font-mono text-[11.5px] text-muted-foreground"
                >
                  {selectedNote.relative_path}
                </span>

                {/* Exception-only inline status badges */}
                {isDirty && (
                  <Badge variant="warning" className="shrink-0 text-[10px]">
                    Unsaved
                  </Badge>
                )}
                {selectedNote.sync_status === "conflict" && (
                  <SyncStatusBadge status="conflict" />
                )}
                {selectedNote.index_status === "failed" && (
                  <IndexStatusBadge status="failed" />
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {/* Save only renders when the user actually has unsaved edits */}
                {selectedNote.file_type !== "pdf" && isDirty && (
                  <Button
                    size="xs"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    title="Save changes (Ctrl+S)"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    Save
                  </Button>
                )}

                {selectedNote.file_type !== "pdf" && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => setViewMode((m) => (m === "read" ? "edit" : "read"))}
                    title={viewMode === "read" ? "Edit Markdown" : "Return to reading view"}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    {viewMode === "read" ? (
                      <>
                        <Pencil className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Edit</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Done</span>
                      </>
                    )}
                  </Button>
                )}

                <Button
                  size="xs"
                  variant="ghost"
                  asChild
                  title="Ask AI grounded specifically in this note"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <Link href={`/ask?note=${encodeURIComponent(selectedNote.id)}`}>
                    <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                    <span className="hidden sm:inline">Ask AI</span>
                  </Link>
                </Button>

                <button
                  type="button"
                  onClick={() => setShowInspector((v) => !v)}
                  title={showInspector ? "Close inspector (⌘I)" : "Note links & details (⌘I)"}
                  aria-label="Toggle note inspector"
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs transition-colors hover:bg-accent hover:text-foreground",
                    showInspector
                      ? "bg-primary-soft text-primary"
                      : "text-muted-foreground"
                  )}
                >
                  <PanelRight className="h-3.5 w-3.5" />
                  {relatedConnections.length > 0 && (
                    <span className="font-mono text-[10.5px]">
                      {relatedConnections.length}
                    </span>
                  )}
                </button>

                {/* ··· Overflow Menu (Split View, Compare, Re-index, Delete) */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="More note actions"
                      title="More actions"
                      className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52 text-xs">
                    {selectedNote.file_type !== "pdf" && (
                      <>
                        <DropdownMenuLabel className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                          View Mode
                        </DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => setViewMode("read")}>
                          <Eye className="mr-2 h-3.5 w-3.5" />
                          <span>Reading View</span>
                          {viewMode === "read" && <Check className="ml-auto h-3.5 w-3.5" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setViewMode("edit")}>
                          <Pencil className="mr-2 h-3.5 w-3.5" />
                          <span>Edit Markdown</span>
                          {viewMode === "edit" && <Check className="ml-auto h-3.5 w-3.5" />}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setViewMode("split")}>
                          <Columns2 className="mr-2 h-3.5 w-3.5" />
                          <span>Split Preview</span>
                          {viewMode === "split" && <Check className="ml-auto h-3.5 w-3.5" />}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                      </>
                    )}

                    <DropdownMenuItem onClick={() => setCompareOpen(true)}>
                      <ArrowLeftRight className="mr-2 h-3.5 w-3.5" />
                      <span>Compare Search Results</span>
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      disabled={reindexing}
                      onClick={() => void handleReindex()}
                    >
                      <RefreshCw
                        className={cn("mr-2 h-3.5 w-3.5", reindexing && "animate-spin")}
                      />
                      <span>{reindexing ? "Refreshing…" : "Refresh AI Index"}</span>
                    </DropdownMenuItem>

                    <DropdownMenuSeparator />

                    <DropdownMenuItem
                      onClick={() => setDeleteDialogOpen(true)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                      <span>Delete Note…</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {/* Slim Alerts: Highlighted Chunk, Parse Warnings, Sync Conflict */}
            <div className="shrink-0 space-y-1.5 px-6 pt-3 empty:hidden">
              {activeChunk && (
                <div className="mx-auto flex max-w-[740px] items-center justify-between gap-2 rounded-md border border-primary/35 bg-primary-soft px-3 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2 text-primary">
                    <Layers className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-medium">
                      Matched Passage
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
                <div className="mx-auto flex max-w-[740px] items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span className="font-semibold">Document warning:</span>{" "}
                    {selectedNote.warnings.join(" · ")}
                  </div>
                </div>
              )}

              {selectedNote.sync_status === "conflict" && (
                <div className="mx-auto flex max-w-[740px] items-center justify-between gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                  <span>
                    Both your managed copy and the external Obsidian source changed. Open{" "}
                    <strong>Import → Local Obsidian Path</strong> to preview &amp; resolve the
                    conflict cleanly.
                  </span>
                </div>
              )}
            </div>

            {/* Airy Reader / Split / Editor Body */}
            <div className="min-h-0 flex-1 overflow-hidden">
              {viewMode === "read" && (
                <div className="themed-scroll h-full overflow-y-auto px-7 py-8 md:px-14">
                  <article className="mx-auto max-w-[740px]">
                    <h1 className="mb-3 text-[26px] leading-tight font-semibold tracking-tight text-foreground">
                      {selectedNote.title}
                    </h1>
                    {selectedNote.tags.length > 0 && (
                      <div className="mb-6 flex flex-wrap gap-1.5">
                        {selectedNote.tags.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setShowVaultPane(true);
                              setSearchMode("filter");
                              setSelectedTag(t);
                            }}
                            className="inline-flex items-center rounded bg-surface-inset px-2 py-0.5 font-mono text-[11px] text-primary transition-colors hover:bg-primary-soft"
                          >
                            #{t}
                          </button>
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
                  </article>
                </div>
              )}

              {viewMode === "edit" && (
                <div className="mx-auto flex h-full max-w-[820px] flex-col gap-3 px-7 py-6 md:px-12">
                  <Input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="h-10 text-base font-semibold"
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
                  <div className="flex min-h-0 flex-col gap-2.5 p-5">
                    <Input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="h-8.5 text-sm font-semibold"
                    />
                    <Textarea
                      value={draftContent}
                      onChange={(e) => setDraftContent(e.target.value)}
                      className="themed-scroll min-h-0 flex-1 resize-none font-mono text-xs leading-relaxed"
                    />
                  </div>
                  <div className="themed-scroll min-h-0 overflow-y-auto p-6">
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

      {/* RIGHT PANE: Closed-by-Default, 2-Tab Responsive Inspector (Overlay < xl, Docked >= xl) */}
      {showInspector && selectedNote && !compareOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setShowInspector(false)}
            className="absolute inset-0 z-20 bg-black/15 xl:hidden"
          />
          <aside className="absolute inset-y-0 right-0 z-30 flex w-[300px] shrink-0 flex-col border-l border-border bg-background shadow-xl xl:static xl:z-auto xl:w-[292px] xl:bg-surface/35 xl:shadow-none">
            <Tabs
              value={inspectorTab}
              onValueChange={(v) => setInspectorTab(v as InspectorTab)}
              className="flex h-full min-h-0 flex-col"
            >
              {/* Aligned 44px Inspector Tab Bar */}
              <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
                <TabsList className="h-7.5 bg-surface-inset/70 p-0.5">
                  <TabsTrigger value="links" className="h-6.5 px-2.5 text-[11.5px]">
                    Links
                  </TabsTrigger>
                  <TabsTrigger value="details" className="h-6.5 px-2.5 text-[11.5px]">
                    Details
                  </TabsTrigger>
                </TabsList>
                <button
                  type="button"
                  onClick={() => setShowInspector(false)}
                  title="Close inspector (⌘I)"
                  aria-label="Close inspector"
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* TAB 1: LINKS (Related Notes, Backlinks, Outgoing Wikilinks) */}
              <TabsContent
                value="links"
                className="themed-scroll mt-0 min-h-0 flex-1 overflow-y-auto p-4"
              >
                <div className="space-y-5 text-xs">
                  {/* Contextual Related Notes (FR-10 / FR-11) */}
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                        <GitBranch className="h-3 w-3" />
                        Related Notes ({relatedConnections.length})
                      </span>
                      <Link
                        href="/graph"
                        className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-primary hover:underline"
                      >
                        Open Map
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
                        No related notes found yet.{" "}
                        <Link
                          href="/graph"
                          className="text-primary hover:underline"
                        >
                          Explore in Map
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
                                  {conn.has_wikilink ? "Linked" : "Suggested"}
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
                </div>
              </TabsContent>

              {/* TAB 2: DETAILS (Status, Hashes, Tags, Indexed Chunks) */}
              <TabsContent
                value="details"
                className="themed-scroll mt-0 min-h-0 flex-1 overflow-y-auto p-4"
              >
                <div className="space-y-5 text-xs">
                  {/* Index & Sync Status */}
                  <div>
                    <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                      Status
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <IndexStatusBadge status={selectedNote.index_status} />
                      <SyncStatusBadge status={selectedNote.sync_status} />
                    </div>
                  </div>

                  {/* Summary & Properties */}
                  <div>
                    <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                      About This Note
                    </div>
                    <dl className="space-y-1.5 rounded-md border border-border bg-background p-2.5">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Words</dt>
                        <dd className="font-mono">{selectedNote.word_count.toLocaleString()}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Indexed Sections</dt>
                        <dd className="font-mono">{selectedNote.chunk_count}</dd>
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
                    <details className="mt-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5">
                      <summary className="cursor-pointer text-[10.5px] font-medium text-muted-foreground hover:text-foreground">
                        Technical info
                      </summary>
                      <dl className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5 text-[10.5px]">
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Content Hash</dt>
                          <dd className="font-mono">{selectedNote.content_hash.slice(0, 10)}</dd>
                        </div>
                        <div className="flex justify-between">
                          <dt className="text-muted-foreground">Indexed Hash</dt>
                          <dd className="font-mono text-success">
                            {selectedNote.indexed_hash?.slice(0, 10) ?? "none"}
                          </dd>
                        </div>
                      </dl>
                    </details>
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
                              setShowVaultPane(true);
                              setSearchMode("filter");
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

                  {/* Indexed Chunks */}
                  <div>
                    <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                      <Layers className="h-3 w-3" />
                      Indexed Sections ({selectedNote.chunks.length})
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
              </TabsContent>
            </Tabs>
          </aside>
        </>
      )}

      {/* Controlled Delete Confirmation Dialog (mounted outside DropdownMenu) */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete &ldquo;{selectedNote?.title}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the managed copy, SQLite metadata, FTS5 entry, and all ChromaDB vectors.
              Your original external Obsidian vault is never modified.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? "Deleting…" : "Delete Note"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Controlled Rename Note Dialog */}
      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open && !renaming) setRenameTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename Note</DialogTitle>
            <DialogDescription>
              Update the title for &ldquo;{renameTarget?.title}&rdquo; and refresh its index.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmRename();
            }}
            className="space-y-4"
          >
            <Input
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              placeholder="Note title"
              autoFocus
              disabled={renaming}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={renaming}
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={renaming || !renameInput.trim()}>
                {renaming ? "Renaming…" : "Save Title"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Controlled Row Delete Confirmation Dialog */}
      <AlertDialog
        open={rowDeleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !rowDeleting) setRowDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete &ldquo;{rowDeleteTarget?.title}&rdquo;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the managed copy, SQLite metadata, FTS5 entry, and all ChromaDB vectors.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rowDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={rowDeleting}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmRowDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {rowDeleting ? "Deleting…" : "Delete Note"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Controlled Bulk Delete Confirmation Dialog */}
      <AlertDialog
        open={bulkDeleteDialogOpen}
        onOpenChange={(open) => {
          if (!open && bulkActionRunning === null) setBulkDeleteDialogOpen(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {selectedNoteIds.size} selected note
              {selectedNoteIds.size === 1 ? "" : "s"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the selected managed copies, SQLite metadata, and ChromaDB
              vectors.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkActionRunning === "delete"}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={bulkActionRunning === "delete"}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmBulkDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {bulkActionRunning === "delete" ? "Deleting…" : "Delete Selected"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
