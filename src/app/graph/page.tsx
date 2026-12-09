"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUpRight,
  Clock,
  Layers,
  Link2,
  Loader2,
  Network,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { FileTypeBadge, ProviderBadge } from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { KnowledgeGraphCanvas } from "@/components/secondbrain/knowledge-graph";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState, SectionLabel } from "@/components/secondbrain/primitives";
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
  deleteInsight,
  generateInsights,
  getKnowledgeGraph,
  listInsights,
  listTags,
  previewInsightClusters,
  type ClusterPreview,
  type GraphResponse,
  type InsightItem,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type MapViewMode = "map" | "insights";

function GraphAndInsightsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawView = searchParams.get("view");
  const [view, setView] = useState<MapViewMode>(rawView === "insights" ? "insights" : "map");

  useEffect(() => {
    if (rawView === "insights") setView("insights");
    else if (rawView === "map") setView("map");
  }, [rawView]);

  const switchView = (next: MapViewMode) => {
    setView(next);
    router.replace(next === "insights" ? "/graph?view=insights" : "/graph");
  };

  // ── Map State ───────────────────────────────────────────────────────────────
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [loading, setLoading] = useState(true);

  const [threshold, setThreshold] = useState(0.42);
  const debouncedThreshold = useDebounce(threshold, 200);
  const [includeWikilinks, setIncludeWikilinks] = useState(true);
  const [includeSemantic, setIncludeSemantic] = useState(true);
  const [selectedTag, setSelectedTag] = useState("__all__");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    try {
      const [gRes, tRes] = await Promise.all([
        getKnowledgeGraph({
          semantic_threshold: debouncedThreshold,
          include_wikilinks: includeWikilinks,
          include_semantic: includeSemantic,
          tag: selectedTag === "__all__" ? null : selectedTag,
        }),
        listTags(),
      ]);
      setGraph(gRes);
      setTags(tRes.tags);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load knowledge map");
    } finally {
      setLoading(false);
    }
  }, [debouncedThreshold, includeWikilinks, includeSemantic, selectedTag]);

  useEffect(() => {
    if (view === "map") {
      void loadGraph();
    }
  }, [view, loadGraph]);

  // ── Topic Insights State (FR-12) ────────────────────────────────────────────
  const [clusters, setClusters] = useState<ClusterPreview[]>([]);
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [distanceThreshold, setDistanceThreshold] = useState(0.55);
  const debouncedDistance = useDebounce(distanceThreshold, 200);
  const [loadingInsights, setLoadingInsights] = useState(false);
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
      toast.error(err instanceof Error ? err.message : "Failed to load topic insights");
    } finally {
      setLoadingInsights(false);
    }
  }, [debouncedDistance]);

  useEffect(() => {
    if (view === "insights") {
      void loadInsights();
    }
  }, [view, loadInsights]);

  const handleSynthesizeCluster = async (cluster: ClusterPreview) => {
    const key = `cluster-${cluster.cluster_index}`;
    setGeneratingKey(key);
    try {
      const res = await generateInsights({
        note_ids: cluster.notes.map((n) => n.id),
        cluster_label: cluster.label,
      });
      setInsights((prev) => [...res.generated, ...prev]);
      toast.success(`Created summary for "${cluster.label}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate summary");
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
        `Created ${res.count} topic summar${res.count === 1 ? "y" : "ies"}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate summaries");
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleDeleteInsight = async (id: string) => {
    try {
      await deleteInsight(id);
      setInsights((prev) => prev.filter((item) => item.id !== id));
      toast.success("Summary removed.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph, selectedNodeId]
  );

  const selectedNeighbors = useMemo(() => {
    if (!graph || !selectedNodeId) return [];
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const list: Array<{
      nodeId: string;
      title: string;
      edgeType: "wikilink" | "semantic" | "both";
      similarity: number | null;
    }> = [];
    for (const e of graph.edges) {
      if (e.source === selectedNodeId || e.target === selectedNodeId) {
        const otherId = e.source === selectedNodeId ? e.target : e.source;
        const other = byId.get(otherId);
        if (other) {
          list.push({
            nodeId: other.id,
            title: other.title,
            edgeType: e.edge_type,
            similarity: e.similarity,
          });
        }
      }
    }
    return list.sort((a, b) => (b.similarity ?? 1) - (a.similarity ?? 1));
  }, [graph, selectedNodeId]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Top Controls Bar: Map | Topic Insights Toggle + View Controls */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {/* View Toggle */}
          <div className="inline-flex rounded-md border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => switchView("map")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors",
                view === "map"
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Network className="h-3.5 w-3.5" />
              Map
            </button>
            <button
              type="button"
              onClick={() => switchView("insights")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors",
                view === "insights"
                  ? "bg-primary-soft text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Topic Insights
            </button>
          </div>

          {view === "map" && (
            <>
              <div className="flex items-center gap-2">
                <Switch
                  id="toggle-wl"
                  checked={includeWikilinks}
                  onCheckedChange={setIncludeWikilinks}
                />
                <Label htmlFor="toggle-wl" className="cursor-pointer text-xs">
                  Note Links
                </Label>
              </div>

              <div className="flex items-center gap-2">
                <Switch
                  id="toggle-sem"
                  checked={includeSemantic}
                  onCheckedChange={setIncludeSemantic}
                />
                <Label htmlFor="toggle-sem" className="cursor-pointer text-xs">
                  AI Connections
                </Label>
              </div>

              <div className="flex w-48 items-center gap-2">
                <span className="shrink-0 text-muted-foreground">Match ≥</span>
                <Slider
                  min={0.2}
                  max={0.85}
                  step={0.02}
                  value={[threshold]}
                  onValueChange={([v]) => setThreshold(Number(v.toFixed(2)))}
                />
                <span className="w-9 font-mono font-semibold text-primary">
                  {Math.round(threshold * 100)}%
                </span>
              </div>

              <Select value={selectedTag} onValueChange={setSelectedTag}>
                <SelectTrigger className="h-7.5 w-36 bg-background text-xs">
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
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          {view === "map" ? (
            <>
              {graph && (
                <div className="hidden items-center gap-2 font-mono text-[11px] text-muted-foreground xl:flex">
                  <span>{graph.stats.node_count} notes</span>
                  <span>·</span>
                  <span>{graph.stats.edge_count} connections</span>
                </div>
              )}
              <Button
                size="xs"
                variant="outline"
                disabled={loading}
                onClick={() => void loadGraph()}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
            </>
          ) : (
            <Button
              size="xs"
              disabled={generatingKey !== null || clusters.length === 0}
              onClick={() => void handleAutoSynthesizeAll()}
            >
              {generatingKey === "__all__" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              Summarize Top Topics
            </Button>
          )}
        </div>
      </div>

      {/* BODY: Map Canvas OR Topic Insights */}
      {view === "map" ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="relative min-w-0 flex-1">
            {loading && !graph ? (
              <div className="p-8">
                <Skeleton className="h-96 w-full rounded-lg" />
              </div>
            ) : !graph || graph.nodes.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8">
                <EmptyState
                  icon={Network}
                  title="Your map is empty"
                  description="Add a few notes first to see how your ideas connect visually."
                  action={
                    <Button size="sm" asChild>
                      <Link href="/">Go to Notes</Link>
                    </Button>
                  }
                />
              </div>
            ) : (
              <KnowledgeGraphCanvas
                nodes={graph.nodes}
                edges={graph.edges}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
              />
            )}
          </div>

          {/* Right Map Inspector */}
          <aside className="themed-scroll hidden w-[296px] shrink-0 overflow-y-auto border-l border-border bg-surface/35 p-4 lg:block">
            {!selectedNode ? (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="font-semibold text-foreground">Map Inspector</div>
                  <p className="mt-1 leading-relaxed text-muted-foreground">
                    Click any note circle to see its tags, direct note links, and AI-discovered
                    connections. Drag circles to arrange or scroll to zoom.
                  </p>
                </div>
                {graph && (
                  <div className="space-y-2 rounded-md border border-border bg-background p-3">
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Overview
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total Notes</span>
                      <span className="font-mono font-medium">{graph.stats.node_count}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Connections</span>
                      <span className="font-mono font-medium">{graph.stats.edge_count}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Unlinked Notes</span>
                      <span className="font-mono font-medium">{graph.stats.isolated_nodes}</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{selectedNode.title}</h3>
                    <FileTypeBadge type={selectedNode.file_type} />
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                    {selectedNode.relative_path}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {selectedNode.tags.length === 0 ? (
                      <span className="text-muted-foreground">Untagged</span>
                    ) : (
                      selectedNode.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[10.5px] text-primary"
                        >
                          #{t}
                        </span>
                      ))
                    )}
                  </div>
                  <Button size="sm" className="mt-3 w-full" asChild>
                    <Link href={`/?note=${encodeURIComponent(selectedNode.id)}`}>
                      Open Note
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </Button>
                </div>

                <div className="border-t border-border pt-3">
                  <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                    Connected Notes ({selectedNeighbors.length})
                  </div>
                  {selectedNeighbors.length === 0 ? (
                    <p className="text-muted-foreground">
                      No connections at this match level. Try lowering the Match slider.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {selectedNeighbors.map((nb) => (
                        <li key={nb.nodeId}>
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(nb.nodeId)}
                            className="flex w-full items-center justify-between gap-2 rounded border border-border bg-background px-2.5 py-2 text-left transition-colors hover:border-primary/40"
                          >
                            <span className="truncate font-medium text-foreground">{nb.title}</span>
                            <div className="flex shrink-0 items-center gap-1">
                              {nb.edgeType === "wikilink" && (
                                <Badge variant="outline" className="gap-0.5 text-[10px]">
                                  <Link2 className="h-2.5 w-2.5" />
                                  Linked
                                </Badge>
                              )}
                              {nb.edgeType === "semantic" && (
                                <Badge variant="info" className="gap-0.5 font-mono text-[10px]">
                                  <Sparkles className="h-2.5 w-2.5" />
                                  {Math.round((nb.similarity ?? 0) * 100)}%
                                </Badge>
                              )}
                              {nb.edgeType === "both" && (
                                <Badge variant="success" className="font-mono text-[10px]">
                                  Linked · {Math.round((nb.similarity ?? 0) * 100)}%
                                </Badge>
                              )}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      ) : (
        /* TOPIC INSIGHTS VIEW (FR-12) */
        <div className="themed-scroll min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-6xl space-y-8 px-5 py-6 md:px-7">
            {/* Auto-detected Topic Groups */}
            <section className="space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <SectionLabel>
                  Topic Groups ({clusters.length}) — Automatically Detected
                </SectionLabel>
                <div className="w-full space-y-1 sm:w-64">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground">Group Broadness</span>
                    <span className="font-mono font-semibold text-primary">
                      {Math.round(distanceThreshold * 100)}%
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
                  title="No topic groups detected yet"
                  description="Add at least 2 related notes or slide Group Broadness higher to group broader themes."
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
                              {Math.round(cl.cohesion_score * 100)}% fit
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
                            Summarize
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Saved Topic Summaries */}
            <section className="space-y-3">
              <SectionLabel>Topic Summaries ({insights.length})</SectionLabel>

              {insights.length === 0 ? (
                <EmptyState
                  icon={Sparkles}
                  title="No topic summaries yet"
                  description="Click 'Summarize' on any topic group above to create an AI summary across those notes."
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
                            {ins.note_ids.length} notes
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
                            {(ins.latency_ms / 1000).toFixed(1)}s
                          </span>
                          <ConfirmAction
                            title="Delete topic summary?"
                            description="This only deletes the summary. Your underlying notes are untouched."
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

                        {ins.citations.length > 0 && (
                          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                            <span className="text-[11px] font-medium text-muted-foreground">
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
          </div>
        </div>
      )}
    </div>
  );
}

export default function GraphPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <GraphAndInsightsInner />
    </Suspense>
  );
}
