"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Clock,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ProviderBadge } from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState, PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { useDebounce } from "@/hooks/use-debounce";
import {
  deleteInsight,
  generateInsights,
  listInsights,
  previewInsightClusters,
  type ClusterPreview,
  type InsightItem,
} from "@/lib/api";

export default function InsightsPage() {
  const router = useRouter();
  const [clusters, setClusters] = useState<ClusterPreview[]>([]);
  const [insights, setInsights] = useState<InsightItem[]>([]);
  const [distanceThreshold, setDistanceThreshold] = useState(0.55);
  const debouncedDistance = useDebounce(distanceThreshold, 200);
  const [loading, setLoading] = useState(true);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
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
      setLoading(false);
    }
  }, [debouncedDistance]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
      toast.success(`Generated ${res.count} cross-note insight summar${res.count === 1 ? "y" : "ies"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Auto-synthesis failed");
    } finally {
      setGeneratingKey(null);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteInsight(id);
      setInsights((prev) => prev.filter((item) => item.id !== id));
      toast.success("Deleted insight.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="FR-12 Cross-Note Synthesis"
        title="Knowledge Insights & Topic Clusters"
        description="Automatically cluster related notes via local cosine agglomerative clustering, then synthesize cited cross-note insights with your active LLM."
        icon={Sparkles}
        actions={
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
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-8 px-5 py-6 md:px-7">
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

          {loading ? (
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
                            href={`/notes?note=${encodeURIComponent(n.id)}`}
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
                        onConfirm={() => handleDelete(ins.id)}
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
                          router.push(`/notes?note=${encodeURIComponent(target.note_id)}`);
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
                            href={`/notes?note=${encodeURIComponent(c.note_id)}`}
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
  );
}
