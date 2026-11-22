"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowUpRight,
  GitBranch,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { ProviderBadge } from "@/components/secondbrain/badges";
import { EmptyState, PageHeader } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { useDebounce } from "@/hooks/use-debounce";
import {
  explainConnection,
  listConnections,
  listTags,
  rateConnection,
  type ConnectionItem,
  type ConnectionStratum,
  type ConnectionsResponse,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

export default function ConnectionsPage() {
  const [data, setData] = useState<ConnectionsResponse | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loading, setLoading] = useState(true);

  const [threshold, setThreshold] = useState(0.42);
  const debouncedThreshold = useDebounce(threshold, 200);
  const [hiddenOnly, setHiddenOnly] = useState(true);
  const [selectedTag, setSelectedTag] = useState("__all__");
  const [stratum, setStratum] = useState<"__all__" | ConnectionStratum>("__all__");

  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [ratingId, setRatingId] = useState<string | null>(null);
  const [compareItem, setCompareItem] = useState<ConnectionItem | null>(null);

  const loadConnections = useCallback(
    async (recompute = true) => {
      setLoading(true);
      try {
        const [connRes, tagRes] = await Promise.all([
          listConnections({
            threshold: debouncedThreshold,
            hidden_only: hiddenOnly,
            tag: selectedTag === "__all__" ? null : selectedTag,
            stratum: stratum === "__all__" ? null : stratum,
            recompute,
          }),
          listTags(),
        ]);
        setData(connRes);
        setTags(tagRes.tags);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to discover connections");
      } finally {
        setLoading(false);
      }
    },
    [debouncedThreshold, hiddenOnly, selectedTag, stratum]
  );

  useEffect(() => {
    void loadConnections(true);
  }, [loadConnections]);

  const handleExplain = async (conn: ConnectionItem, forceRefresh = false) => {
    setExplainingId(conn.id);
    try {
      const updated = await explainConnection(conn.id, forceRefresh);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev
      );
      if (compareItem?.id === updated.id) setCompareItem(updated);
      toast.success(
        updated.cached
          ? "Loaded cached bridge explanation."
          : `Explained via ${updated.explanation_provider} (${updated.explanation_model}).`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Explanation failed");
    } finally {
      setExplainingId(null);
    }
  };

  const handleRate = async (conn: ConnectionItem, stars: number) => {
    setRatingId(conn.id);
    try {
      const updated = await rateConnection(conn.id, stars);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
            }
          : prev
      );
      if (compareItem?.id === updated.id) setCompareItem(updated);
      toast.success(`Rated connection ${stars}/5.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rating failed");
    } finally {
      setRatingId(null);
    }
  };

  const items = data?.items ?? [];
  const ratedCount = items.filter((i) => i.user_rating !== null).length;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="FR-10 & FR-11 Knowledge Discovery"
        title="Semantic Note Connections"
        description="Surface hidden conceptual links across active note centroids, request on-demand grounded explanations, and rate relevance (1–5) for evaluation."
        icon={GitBranch}
        actions={
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void loadConnections(true)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Recompute Pairs
          </Button>
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 md:px-7">
        {/* Filter Controls */}
        <div className="grid gap-4 rounded-lg border border-border bg-surface/50 p-4 md:grid-cols-4 md:items-end">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Min Cosine Similarity</span>
              <span className="font-mono font-semibold text-primary">
                {threshold.toFixed(2)}
              </span>
            </div>
            <Slider
              min={0.2}
              max={0.85}
              step={0.02}
              value={[threshold]}
              onValueChange={([v]) => setThreshold(Number(v.toFixed(2)))}
            />
          </div>

          <div>
            <Label className="text-xs">Tag Filter</Label>
            <Select value={selectedTag} onValueChange={setSelectedTag}>
              <SelectTrigger className="mt-1 h-8.5 bg-background text-xs">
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

          <div>
            <Label className="text-xs">Similarity Stratum</Label>
            <Select
              value={stratum}
              onValueChange={(v) => setStratum(v as "__all__" | ConnectionStratum)}
            >
              <SelectTrigger className="mt-1 h-8.5 bg-background text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">All strata</SelectItem>
                <SelectItem value="high">High (≥ 0.65)</SelectItem>
                <SelectItem value="medium">Medium (0.50 – 0.64)</SelectItem>
                <SelectItem value="borderline">Borderline (&lt; 0.50)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between rounded-md border border-border bg-background px-3 py-2">
            <Label htmlFor="hidden-only-switch" className="cursor-pointer text-xs">
              Hidden links only
            </Label>
            <Switch
              id="hidden-only-switch"
              checked={hiddenOnly}
              onCheckedChange={setHiddenOnly}
            />
          </div>
        </div>

        {/* Summary Telemetry Strip */}
        {data && (
          <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Showing Connections</div>
              <div className="mt-1 font-mono text-lg font-semibold">{data.total}</div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Hidden (No Wikilink)</div>
              <div className="mt-1 font-mono text-lg font-semibold text-primary">
                {data.hidden_count}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Already Wikilinked</div>
              <div className="mt-1 font-mono text-lg font-semibold">{data.linked_count}</div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Rated in View</div>
              <div className="mt-1 font-mono text-lg font-semibold text-success">
                {ratedCount} / {items.length}
              </div>
            </div>
          </div>
        )}

        {/* Dual-Note Side-by-Side Comparison Panel */}
        {compareItem && (
          <div className="rounded-lg border border-primary/40 bg-card">
            <div className="flex items-center justify-between border-b border-border bg-primary-soft/40 px-4 py-2.5 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-primary">
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Side-by-Side Note Preview · {Math.round(compareItem.similarity * 100)}% cosine
              </span>
              <Button size="xs" variant="ghost" onClick={() => setCompareItem(null)}>
                Close Preview
              </Button>
            </div>
            <div className="grid divide-y divide-border md:grid-cols-2 md:divide-x md:divide-y-0">
              {[compareItem.note_a, compareItem.note_b].map((note) => (
                <div key={note.id} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/notes?note=${encodeURIComponent(note.id)}`}
                      className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {note.title}
                    </Link>
                    <Link
                      href={`/notes?note=${encodeURIComponent(note.id)}`}
                      className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline"
                    >
                      Open
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {note.relative_path}
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                    {note.snippet || "No preview text available."}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Connections List */}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-lg" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={GitBranch}
            title="No semantic connections at this threshold"
            description="Import at least 2 related notes, lower the similarity threshold slider, or disable 'Hidden links only' to see already wikilinked pairs."
          />
        ) : (
          <div className="space-y-3">
            {items.map((conn) => {
              const pct = Math.round(conn.similarity * 100);
              const isExplaining = explainingId === conn.id;
              return (
                <div
                  key={conn.id}
                  className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-border-strong"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/notes?note=${encodeURIComponent(conn.note_a.id)}`}
                          className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {conn.note_a.title}
                        </Link>
                        <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <Link
                          href={`/notes?note=${encodeURIComponent(conn.note_b.id)}`}
                          className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {conn.note_b.title}
                        </Link>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-primary-soft px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                          {pct}% similarity
                        </span>
                        <Badge
                          variant={
                            conn.stratum === "high"
                              ? "success"
                              : conn.stratum === "medium"
                                ? "info"
                                : "outline"
                          }
                          className="text-[10px] capitalize"
                        >
                          {conn.stratum}
                        </Badge>
                        {conn.has_wikilink ? (
                          <Badge variant="secondary" className="gap-1 text-[10px]">
                            <Link2 className="h-3 w-3" />
                            Wikilinked
                          </Badge>
                        ) : (
                          <Badge variant="warning" className="text-[10px]">
                            Hidden Link
                          </Badge>
                        )}
                        {conn.shared_tags.map((t) => (
                          <span
                            key={t}
                            className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setCompareItem(conn)}
                      >
                        Compare Notes
                      </Button>
                      <Button
                        size="xs"
                        variant={conn.explanation ? "outline" : "default"}
                        disabled={isExplaining}
                        onClick={() => void handleExplain(conn, Boolean(conn.explanation))}
                      >
                        {isExplaining ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {conn.explanation ? "Re-explain" : "Explain Connection"}
                      </Button>
                    </div>
                  </div>

                  {/* Cached or Fresh LLM Bridge Explanation */}
                  {conn.explanation && (
                    <div className="mt-3 rounded-md border border-border bg-surface/60 p-3 text-xs leading-relaxed text-foreground">
                      <p>{conn.explanation}</p>
                      {conn.explanation_provider && (
                        <div className="mt-2">
                          <ProviderBadge
                            provider={conn.explanation_provider}
                            model={conn.explanation_model ?? "unknown"}
                            isLocalOnly={conn.explanation_is_local}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* 1-5 Relevance Rating Footer */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-xs">
                    <span className="text-muted-foreground">
                      Relevance rating (feeds Section 5 evaluation):
                    </span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (conn.user_rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            disabled={ratingId === conn.id}
                            onClick={() => void handleRate(conn, star)}
                            aria-label={`Rate ${star} out of 5`}
                            className={cn(
                              "rounded p-1 transition-colors hover:bg-accent",
                              active ? "text-warning" : "text-muted-foreground/40"
                            )}
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={active ? "currentColor" : "none"}
                            />
                          </button>
                        );
                      })}
                      {conn.user_rating !== null && (
                        <span className="ml-1 font-mono text-[11px] font-medium text-foreground">
                          {conn.user_rating}/5
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
