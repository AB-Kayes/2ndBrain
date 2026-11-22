"use client";

import { useCallback, useEffect, useState } from "react";
import DOMPurify from "dompurify";
import {
  ArrowLeft,
  ArrowUpRight,
  Clock,
  FileSearch,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { FileTypeBadge } from "@/components/secondbrain/badges";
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
import {
  compareSearch,
  type SearchCompareResponse,
  type TagCount,
} from "@/lib/api";

interface SearchComparePanelProps {
  initialQuery?: string;
  tags: TagCount[];
  onOpenNote: (noteId: string, chunkIndex?: number | null) => void;
  onClose: () => void;
}

export function SearchComparePanel({
  initialQuery = "",
  tags,
  onOpenNote,
  onClose,
}: SearchComparePanelProps) {
  const [query, setQuery] = useState(initialQuery);
  const [topK, setTopK] = useState("10");
  const [tag, setTag] = useState("__all__");
  const [fileType, setFileType] = useState("__all__");
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<SearchCompareResponse | null>(null);

  const executeSearch = useCallback(
    async (rawQuery: string) => {
      const cleaned = rawQuery.trim();
      if (!cleaned) return;
      setSearching(true);
      try {
        const res = await compareSearch({
          query: cleaned,
          top_k: Number(topK),
          tag: tag === "__all__" ? null : tag,
          file_type: fileType === "__all__" ? null : fileType,
        });
        setResult(res);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Search failed");
      } finally {
        setSearching(false);
      }
    },
    [topK, tag, fileType]
  );

  useEffect(() => {
    if (initialQuery.trim()) {
      setQuery(initialQuery);
      void executeSearch(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSearch(query);
  };

  const semanticOnlySet = new Set(result?.semantic_only_note_ids ?? []);
  const keywordOnlySet = new Set(result?.keyword_only_note_ids ?? []);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface/40 px-4 py-2">
        <div className="flex items-center gap-2 text-xs">
          <Button size="xs" variant="outline" onClick={onClose}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Note
          </Button>
          <span className="font-semibold text-foreground">
            Side-by-Side Search Compare (Semantic vs. Keyword FTS5)
          </span>
        </div>
        <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
          ChromaDB MiniLM vs. SQLite FTS5 BM25
        </span>
      </div>

      {/* Scrollable Compare Canvas */}
      <div className="themed-scroll min-h-0 flex-1 overflow-y-auto px-5 py-5 md:px-7">
        <div className="mx-auto max-w-5xl space-y-5">
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-2 rounded-lg border border-border bg-surface/50 p-3 md:flex-row md:items-center"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Try a conceptual query whose exact words don't appear in your note…"
                className="h-9 bg-background pl-8 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Select value={tag} onValueChange={setTag}>
                <SelectTrigger className="h-9 w-32 bg-background text-xs">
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

              <Select value={fileType} onValueChange={setFileType}>
                <SelectTrigger className="h-9 w-24 bg-background text-xs">
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">All types</SelectItem>
                  <SelectItem value="md">MD</SelectItem>
                  <SelectItem value="pdf">PDF</SelectItem>
                  <SelectItem value="txt">TXT</SelectItem>
                </SelectContent>
              </Select>

              <Select value={topK} onValueChange={setTopK}>
                <SelectTrigger className="h-9 w-24 bg-background text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="5">Top 5</SelectItem>
                  <SelectItem value="10">Top 10</SelectItem>
                  <SelectItem value="20">Top 20</SelectItem>
                </SelectContent>
              </Select>

              <Button type="submit" size="sm" className="h-9 px-4" disabled={searching}>
                {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Compare"}
              </Button>
            </div>
          </form>

          {!result && !searching && (
            <EmptyState
              icon={FileSearch}
              title="Compare Semantic vs. Keyword Search"
              description="Click any result to jump straight to that note and highlighted passage in your Workspace."
            />
          )}

          {searching && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Skeleton className="h-60 w-full rounded-lg" />
              <Skeleton className="h-60 w-full rounded-lg" />
            </div>
          )}

          {result && !searching && (
            <>
              <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">Semantic Only</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold text-primary">
                    {result.semantic_only_note_ids.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">Overlap</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold">
                    {result.overlap_note_ids.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">Keyword Only</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold">
                    {result.keyword_only_note_ids.length}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-muted-foreground">Latency (Sem / KW)</div>
                  <div className="mt-1 flex items-center gap-1 font-mono text-xs font-medium">
                    <Clock className="h-3 w-3 text-muted-foreground" />
                    <span>{result.semantic.latency_ms.toFixed(1)} ms</span>
                    <span className="text-muted-foreground">/</span>
                    <span>{result.keyword.latency_ms.toFixed(1)} ms</span>
                  </div>
                </div>
              </div>

              <div className="grid gap-5 lg:grid-cols-2">
                {/* Semantic Column */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-border pb-1.5 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                      Semantic ({result.semantic.hits.length})
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {result.semantic.latency_ms.toFixed(1)} ms
                    </span>
                  </div>

                  {result.semantic.hits.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                      No semantic hits found.
                    </div>
                  ) : (
                    result.semantic.hits.map((hit, idx) => (
                      <div
                        key={`${hit.note_id}-${idx}`}
                        className="rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-muted-foreground">
                                #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenNote(hit.note_id, hit.chunk_index)}
                                className="truncate text-left text-sm font-semibold hover:text-primary hover:underline"
                              >
                                {hit.title}
                              </button>
                              <FileTypeBadge type={hit.file_type} />
                              {semanticOnlySet.has(hit.note_id) && (
                                <Badge variant="info" className="text-[10px]">
                                  Semantic Only
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
                              {hit.relative_path}
                              {hit.heading_path ? ` · ${hit.heading_path}` : ""}
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                            {Math.max(0, Math.min(100, Math.round(hit.score * 100)))}%
                          </span>
                        </div>
                        <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                          {hit.snippet}
                        </p>
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => onOpenNote(hit.note_id, hit.chunk_index)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                          >
                            Open chunk
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Keyword FTS5 Column */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between border-b border-border pb-1.5 text-xs">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Search className="h-3.5 w-3.5 text-muted-foreground" />
                      Keyword FTS5 ({result.keyword.hits.length})
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {result.keyword.latency_ms.toFixed(1)} ms
                    </span>
                  </div>

                  {result.keyword.hits.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                      No literal keyword matches — semantic search shines on conceptual queries.
                    </div>
                  ) : (
                    result.keyword.hits.map((hit, idx) => {
                      const safeHtml = DOMPurify.sanitize(hit.snippet, {
                        ALLOWED_TAGS: ["mark"],
                        ALLOWED_ATTR: [],
                      });
                      return (
                        <div
                          key={`${hit.note_id}-${idx}`}
                          className="rounded-lg border border-border bg-card p-3 transition-colors hover:border-border-strong"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  #{idx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onOpenNote(hit.note_id, null)}
                                  className="truncate text-left text-sm font-semibold hover:text-primary hover:underline"
                                >
                                  {hit.title}
                                </button>
                                <FileTypeBadge type={hit.file_type} />
                                {keywordOnlySet.has(hit.note_id) && (
                                  <Badge variant="outline" className="text-[10px]">
                                    Keyword Only
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10.5px] text-muted-foreground">
                                {hit.relative_path}
                              </div>
                            </div>
                            <span className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                              BM25 {hit.score.toFixed(2)}
                            </span>
                          </div>
                          <p
                            className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-muted-foreground [&_mark]:rounded [&_mark]:bg-primary-soft [&_mark]:px-1 [&_mark]:font-medium [&_mark]:text-primary"
                            dangerouslySetInnerHTML={{ __html: safeHtml }}
                          />
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              onClick={() => onOpenNote(hit.note_id, null)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                              Open note
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
