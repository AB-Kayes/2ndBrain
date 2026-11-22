"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import DOMPurify from "dompurify";
import {
  ArrowUpRight,
  Clock,
  FileSearch,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { FileTypeBadge } from "@/components/secondbrain/badges";
import { EmptyState, PageHeader } from "@/components/secondbrain/primitives";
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
  listTags,
  type SearchCompareResponse,
  type TagCount,
} from "@/lib/api";

function SearchCompareInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialQ = searchParams.get("q") ?? "";

  const [query, setQuery] = useState(initialQ);
  const [topK, setTopK] = useState("10");
  const [tag, setTag] = useState("__all__");
  const [fileType, setFileType] = useState("__all__");
  const [tags, setTags] = useState<TagCount[]>([]);
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<SearchCompareResponse | null>(null);

  useEffect(() => {
    listTags()
      .then((res) => setTags(res.tags))
      .catch(() => {});
  }, []);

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
    if (initialQ.trim()) {
      void executeSearch(initialQ);
    }
    // Only auto-run on initial URL load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    router.replace(`/search?q=${encodeURIComponent(query.trim())}`);
    void executeSearch(query);
  };

  const semanticOnlySet = new Set(result?.semantic_only_note_ids ?? []);
  const keywordOnlySet = new Set(result?.keyword_only_note_ids ?? []);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="FR-06 Retrieval Comparison"
        title="Semantic vs. Keyword Search"
        description="Compare local ChromaDB semantic embeddings (all-MiniLM-L6-v2) side-by-side against SQLite FTS5 BM25 keyword matching."
        icon={Search}
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 md:px-7">
        {/* Search & Filter Form */}
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface/50 p-3.5 md:flex-row md:items-center"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Try a conceptual query (e.g. 'prevent stale search reads during reindex')…"
              className="h-9 bg-background pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={tag} onValueChange={setTag}>
              <SelectTrigger className="h-9 w-36 bg-background text-xs">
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
              <SelectTrigger className="h-9 w-28 bg-background text-xs">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All types</SelectItem>
                <SelectItem value="md">Markdown</SelectItem>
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
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Compare"
              )}
            </Button>
          </div>
        </form>

        {/* Results */}
        {!result && !searching && (
          <EmptyState
            icon={FileSearch}
            title="Run a side-by-side retrieval test"
            description="Semantic search retrieves conceptually related notes even when exact words differ, while SQLite FTS5 matches literal stemmed keywords."
          />
        )}

        {searching && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-64 w-full rounded-lg" />
            <Skeleton className="h-64 w-full rounded-lg" />
          </div>
        )}

        {result && !searching && (
          <>
            {/* Overlap & Latency Summary Strip */}
            <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3">
                <div className="text-[11px] text-muted-foreground">Semantic Only</div>
                <div className="mt-1 font-mono text-lg font-semibold text-primary">
                  {result.semantic_only_note_ids.length}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-muted-foreground">Shared Overlap</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {result.overlap_note_ids.length}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-muted-foreground">Keyword Only</div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground">
                  {result.keyword_only_note_ids.length}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-muted-foreground">Latency (Sem vs KW)</div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-xs font-medium text-foreground">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>{result.semantic.latency_ms.toFixed(1)} ms</span>
                  <span className="text-muted-foreground">/</span>
                  <span>{result.keyword.latency_ms.toFixed(1)} ms</span>
                </div>
              </div>
            </div>

            {/* Dual Column Comparison */}
            <div className="grid gap-5 lg:grid-cols-2">
              {/* Left: Semantic Search */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-semibold">
                      Semantic Search ({result.semantic.hits.length})
                    </h2>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    ChromaDB · {result.semantic.latency_ms.toFixed(1)} ms
                  </span>
                </div>

                {result.semantic.hits.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No semantic hits found. Import and index notes first.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {result.semantic.hits.map((hit, idx) => {
                      const pct = Math.max(0, Math.min(100, Math.round(hit.score * 100)));
                      const href = `/notes?note=${encodeURIComponent(hit.note_id)}${
                        hit.chunk_index !== null ? `&chunk=${hit.chunk_index}` : ""
                      }`;
                      return (
                        <div
                          key={`${hit.note_id}-${idx}`}
                          className="rounded-lg border border-border bg-card p-3.5 transition-colors hover:border-primary/40"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  #{idx + 1}
                                </span>
                                <Link
                                  href={href}
                                  className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                                >
                                  {hit.title}
                                </Link>
                                <FileTypeBadge type={hit.file_type} />
                                {semanticOnlySet.has(hit.note_id) && (
                                  <Badge variant="info" className="text-[10px]">
                                    Semantic Only
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                {hit.relative_path}
                                {hit.heading_path ? ` · ${hit.heading_path}` : ""}
                              </div>
                            </div>
                            <span className="shrink-0 rounded bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                              {pct}%
                            </span>
                          </div>

                          <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                            {hit.snippet}
                          </p>

                          <div className="mt-3 flex items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              {hit.tags.slice(0, 4).map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                            <Link
                              href={href}
                              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                              Open chunk
                              <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Keyword FTS5 Search */}
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <div className="flex items-center gap-2">
                    <Search className="h-4 w-4 text-muted-foreground" />
                    <h2 className="text-sm font-semibold">
                      Keyword Search ({result.keyword.hits.length})
                    </h2>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    SQLite FTS5 BM25 · {result.keyword.latency_ms.toFixed(1)} ms
                  </span>
                </div>

                {result.keyword.hits.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                    No literal keyword matches — semantic search shines on conceptual or synonym
                    queries!
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {result.keyword.hits.map((hit, idx) => {
                      const safeSnippetHtml = DOMPurify.sanitize(hit.snippet, {
                        ALLOWED_TAGS: ["mark"],
                        ALLOWED_ATTR: [],
                      });
                      const href = `/notes?note=${encodeURIComponent(hit.note_id)}`;
                      return (
                        <div
                          key={`${hit.note_id}-${idx}`}
                          className="rounded-lg border border-border bg-card p-3.5 transition-colors hover:border-border-strong"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  #{idx + 1}
                                </span>
                                <Link
                                  href={href}
                                  className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                                >
                                  {hit.title}
                                </Link>
                                <FileTypeBadge type={hit.file_type} />
                                {keywordOnlySet.has(hit.note_id) && (
                                  <Badge variant="outline" className="text-[10px]">
                                    Keyword Only
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                                {hit.relative_path}
                              </div>
                            </div>
                            <span className="shrink-0 rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                              BM25 {hit.score.toFixed(2)}
                            </span>
                          </div>

                          <p
                            className="mt-2 line-clamp-3 text-xs leading-relaxed text-muted-foreground [&_mark]:rounded [&_mark]:bg-primary-soft [&_mark]:px-1 [&_mark]:font-medium [&_mark]:text-primary"
                            dangerouslySetInnerHTML={{ __html: safeSnippetHtml }}
                          />

                          <div className="mt-3 flex items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1">
                              {hit.tags.slice(0, 4).map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                            <Link
                              href={href}
                              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
                            >
                              Open note
                              <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <SearchCompareInner />
    </Suspense>
  );
}
