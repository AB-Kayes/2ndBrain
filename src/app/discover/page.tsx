"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Clock,
  Compass,
  GitBranch,
  Layers,
  Link2,
  Loader2,
  Network,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ProviderBadge } from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState, PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebounce } from "@/hooks/use-debounce";
import {
  deleteInsight,
  explainConnection,
  generateInsights,
  listConnections,
  listInsights,
  listTags,
  previewInsightClusters,
  rateConnection,
  type ClusterPreview,
  type ConnectionItem,
  type ConnectionStratum,
  type ConnectionsResponse,
  type InsightItem,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type DiscoverTab = "connections" | "insights";

function DiscoverHubInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const initialTab: DiscoverTab = rawTab === "insights" ? "insights" : "connections";
  const [activeTab, setActiveTab] = useState<DiscoverTab>(initialTab);

  useEffect(() => {
    if (rawTab === "insights" || rawTab === "connections") {
      setActiveTab(rawTab);
    }
  }, [rawTab]);

  const handleTabChange = (next: string) => {
    const val: DiscoverTab = next === "insights" ? "insights" : "connections";
    setActiveTab(val);
    router.replace(`/discover?tab=${val}`);
  };

  // ── Connections State (FR-10 / FR-11) ──────────────────────────────────────
  const [connData, setConnData] = useState<ConnectionsResponse | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loadingConns, setLoadingConns] = useState(true);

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
      setLoadingConns(true);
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
        setConnData(connRes);
        setTags(tagRes.tags);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to discover connections");
      } finally {
        setLoadingConns(false);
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
      setConnData((prev) =>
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
      setConnData((prev) =>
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

  // ── Insights & Topic Clusters State (FR-12) ────────────────────────────────
  const [clusters, setClusters] = useState<ClusterPreview[]>([]);
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [distanceThreshold, setDistanceThreshold] = useState(0.55);
  const debouncedDistance = useDebounce(distanceThreshold, 200);
  const [loadingInsights, setLoadingInsights] = useState(true);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);

  const loadInsights = useCallback(async () => {
    setLoadingInsights(true);
    try {
      const [clRes, insRes] = await Promise.all([
        previewInsightClusters({ distance_threshold: debouncedDistance, max_clusters: 8 }),
        listInsights(50),
      ]);
      setClusters(clRes.clusters);
      setInsights(insRes.items);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load insights");
    } finally {
      setLoadingInsights(false);
    }
  }, [debouncedDistance]);

  useEffect(() => {
    void loadInsights();
  }, [loadInsights]);

  const handleSynthesizeCluster = async (cluster: ClusterPreview) => {
    const key = `cluster-${cluster.cluster_index}`;
    setGeneratingKey(key);
    try {
      const res = await generateInsights({
        note_ids: cluster.notes.map((n) => n.id),
        cluster_label: cluster.label,
      });
      setInsights((prev) => [...res.generated, ...prev]);
      toast.success(`Generated insight summary for "${cluster.label}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Insight generation failed");
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleAutoSynthesizeAll = async () => {
    setGeneratingKey("__all__");
    try {
      const res = await generateInsights({
        distance_threshold: distanceThreshold,
        max_clusters: 3,
      });
      setInsights((prev) => [...res.generated, ...prev]);
      toast.success(
        `Generated ${res.count} cross-note insight summar${res.count === 1 ? "y" : "ies"}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Auto-synthesis failed");
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleDeleteInsight = async (id: string) => {
    try {
      await deleteInsight(id);
      setInsights((prev) => prev.filter((item) => item.id !== id));
      toast.success("Deleted insight.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const connItems = connData?.items ?? [];
  const ratedCount = connItems.filter((i) => i.user_rating !== null).length;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="FR-10, FR-11 & FR-12 Knowledge Discovery"
        title="Discover Connections & Insights"
        description="Uncover hidden semantic links between notes with cached LLM explanations, or group related notes locally to synthesize cited cross-note insights."
        icon={Compass}
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link href="/graph">
                <Network className="h-3.5 w-3.5" />
                Open 2D Graph
              </Link>
            </Button>
            {activeTab === "connections" ? (
              <Button
                size="sm"
                variant="default"
                disabled={loadingConns}
                onClick={() => void loadConnections(true)}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingConns ? "animate-spin" : ""}`} />
                Recompute Pairs
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={generatingKey !== null || clusters.length === 0}
                onClick={() => void handleAutoSynthesizeAll()}
              >
                {generatingKey === "__all__" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Synthesize Top Clusters
              </Button>
            )}
          </div>
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 md:px-7">
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="grid w-full max-w-md grid-cols-2">
            <TabsTrigger value="connections" className="gap-1.5 text-xs">
              <GitBranch className="h-3.5 w-3.5" />
              Connections ({connData?.total ?? 0})
            </TabsTrigger>
            <TabsTrigger value="insights" className="gap-1.5 text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              Insights ({insights.length})
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: SEMANTIC NOTE CONNECTIONS */}
          <TabsContent value="connections" className="mt-5 space-y-6">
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
            {connData && (
              <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-4 py-3">
                  <div className="text-[11px] text-muted-foreground">Showing Connections</div>
                  <div className="mt-1 font-mono text-lg font-semibold">{connData.total}</div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-muted-foreground">Hidden (No Wikilink)</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-primary">
                    {connData.hidden_count}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-muted-foreground">Already Wikilinked</div>
                  <div className="mt-1 font-mono text-lg font-semibold">
                    {connData.linked_count}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[11px] text-muted-foreground">Rated in View</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-success">
                    {ratedCount} / {connItems.length}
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
                          href={`/?note=${encodeURIComponent(note.id)}`}
                          className="truncate text-sm font-semibold text-foreground hover:text-primary hover:underline"
                        >
                          {note.title}
                        </Link>
                        <Link
                          href={`/?note=${encodeURIComponent(note.id)}`}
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
            {loadingConns ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-32 w-full rounded-lg" />
                ))}
              </div>
            ) : connItems.length === 0 ? (
              <EmptyState
                icon={GitBranch}
                title="No semantic connections at this threshold"
                description="Import at least 2 related notes, lower the similarity threshold slider, or disable 'Hidden links only' to see already wikilinked pairs."
              />
            ) : (
              <div className="space-y-3">
                {connItems.map((conn) => {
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
                              href={`/?note=${encodeURIComponent(conn.note_a.id)}`}
                              className="text-sm font-semibold text-foreground hover:text-primary hover:underline"
                            >
                              {conn.note_a.title}
                            </Link>
                            <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <Link
                              href={`/?note=${encodeURIComponent(conn.note_b.id)}`}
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
          </TabsContent>

          {/* TAB 2: TOPIC CLUSTERS & CROSS-NOTE INSIGHTS */}
          <TabsContent value="insights" className="mt-5 space-y-8">
            {/* Detected Local Clusters */}
            <section className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <SectionLabel>
                  Detected Local Clusters ({clusters.length}) — Zero LLM Cost
                </SectionLabel>
                <div className="w-full space-y-1 sm:w-64">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">Cluster Distance Threshold</span>
                    <span className="font-mono font-semibold text-primary">
                      {distanceThreshold.toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    min={0.15}
                    max={0.85}
                    step={0.05}
                    value={[distanceThreshold]}
                    onValueChange={([v]) => setDistanceThreshold(Number(v.toFixed(2)))}
                  />
                </div>
              </div>

              {loadingInsights ? (
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-36 w-full rounded-lg" />
                  ))}
                </div>
              ) : clusters.length === 0 ? (
                <EmptyState
                  icon={Layers}
                  title="No multi-note topic clusters detected"
                  description="Import at least 2 topically related notes or slide the distance threshold higher to group broader themes."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {clusters.map((cl) => {
                    const key = `cluster-${cl.cluster_index}`;
                    const busy = generatingKey === key;
                    return (
                      <div
                        key={cl.cluster_index}
                        className="flex flex-col justify-between rounded-lg border border-border bg-card p-4"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-foreground">{cl.label}</h3>
                            <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-primary">
                              {Math.round(cl.cohesion_score * 100)}% cohesion
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1">
                            {cl.notes.map((n) => (
                              <Link
                                key={n.id}
                                href={`/?note=${encodeURIComponent(n.id)}`}
                                className="inline-flex max-w-full items-center truncate rounded border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground hover:border-primary/40 hover:text-primary"
                              >
                                {n.title}
                              </Link>
                            ))}
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-2.5">
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {cl.note_count} notes
                          </span>
                          <Button
                            size="xs"
                            variant="outline"
                            disabled={generatingKey !== null}
                            onClick={() => void handleSynthesizeCluster(cl)}
                          >
                            {busy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            Synthesize
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Persisted Cross-Note Insights Feed */}
            <section className="space-y-3">
              <SectionLabel>Generated Insight Summaries ({insights.length})</SectionLabel>

              {insights.length === 0 ? (
                <EmptyState
                  icon={Sparkles}
                  title="No insight summaries generated yet"
                  description="Click 'Synthesize' on any detected cluster above to generate a cited cross-note synthesis."
                />
              ) : (
                <div className="space-y-4">
                  {insights.map((ins) => (
                    <article
                      key={ins.id}
                      className="overflow-hidden rounded-lg border border-border bg-card"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/40 px-5 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-foreground">
                            {ins.cluster_label}
                          </h3>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {ins.note_ids.length} notes · {Math.round(ins.cohesion_score * 100)}%
                          </Badge>
                          {ins.key_themes.slice(0, 4).map((theme) => (
                            <span
                              key={theme}
                              className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[10px] text-primary"
                            >
                              #{theme}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <ProviderBadge
                            provider={ins.provider_used}
                            model={ins.model_used}
                            isLocalOnly={ins.is_local_only}
                          />
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                            <Clock className="h-3 w-3" />
                            {ins.latency_ms.toFixed(0)} ms
                          </span>
                          <ConfirmAction
                            title="Delete insight summary?"
                            description="This removes the generated insight from SQLite. Your underlying notes are untouched."
                            confirmLabel="Delete"
                            onConfirm={() => handleDeleteInsight(ins.id)}
                            trigger={
                              <Button
                                size="xs"
                                variant="ghost"
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            }
                          />
                        </div>
                      </div>

                      <div className="p-5">
                        <PlatformMarkdown
                          content={ins.summary_markdown}
                          citations={ins.citations}
                          onCitationClick={(idx) => {
                            const target = ins.citations.find((c) => c.index === idx);
                            if (target) {
                              router.push(`/?note=${encodeURIComponent(target.note_id)}`);
                            }
                          }}
                        />

                        {/* Source Notes Row */}
                        {ins.citations.length > 0 && (
                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                            <span className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">
                              Sources:
                            </span>
                            {ins.citations.map((c) => (
                              <Link
                                key={c.note_id}
                                href={`/?note=${encodeURIComponent(c.note_id)}`}
                                className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                              >
                                <span className="font-mono text-[10px] text-primary">
                                  [{c.index}]
                                </span>
                                <span>{c.title}</span>
                                <ArrowUpRight className="h-3 w-3 text-muted-foreground" />
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <DiscoverHubInner />
    </Suspense>
  );
}
