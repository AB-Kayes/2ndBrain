"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Link2,
  Network,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { FileTypeBadge } from "@/components/secondbrain/badges";
import { KnowledgeGraphCanvas } from "@/components/secondbrain/knowledge-graph";
import { EmptyState } from "@/components/secondbrain/primitives";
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
  getKnowledgeGraph,
  listTags,
  type GraphResponse,
  type TagCount,
} from "@/lib/api";

export default function GraphPage() {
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
      toast.error(err instanceof Error ? err.message : "Failed to load knowledge graph");
    } finally {
      setLoading(false);
    }
  }, [debouncedThreshold, includeWikilinks, includeSemantic, selectedTag]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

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
      {/* Compact Edge-to-Edge Graph Controls Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-surface/50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2">
            <Switch
              id="toggle-wl"
              checked={includeWikilinks}
              onCheckedChange={setIncludeWikilinks}
            />
            <Label htmlFor="toggle-wl" className="cursor-pointer text-xs">
              [[Wikilinks]]
            </Label>
          </div>

          <div className="flex items-center gap-2">
            <Switch
              id="toggle-sem"
              checked={includeSemantic}
              onCheckedChange={setIncludeSemantic}
            />
            <Label htmlFor="toggle-sem" className="cursor-pointer text-xs">
              AI Semantic
            </Label>
          </div>

          <div className="flex w-44 items-center gap-2">
            <span className="shrink-0 text-muted-foreground">Sim ≥</span>
            <Slider
              min={0.2}
              max={0.85}
              step={0.02}
              value={[threshold]}
              onValueChange={([v]) => setThreshold(Number(v.toFixed(2)))}
            />
            <span className="w-8 font-mono font-semibold text-primary">
              {threshold.toFixed(2)}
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
        </div>

        <div className="flex items-center gap-3">
          {graph && (
            <div className="hidden items-center gap-2 font-mono text-[11px] text-muted-foreground xl:flex">
              <span>{graph.stats.node_count} nodes</span>
              <span>·</span>
              <span>{graph.stats.wikilink_edges} wikilinks</span>
              <span>·</span>
              <span>{graph.stats.semantic_edges} semantic</span>
              <span>·</span>
              <span>{graph.stats.hybrid_edges} both</span>
            </div>
          )}
          <Button size="xs" variant="outline" disabled={loading} onClick={() => void loadGraph()}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Canvas + Right Node Inspector */}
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
                title="Knowledge graph is empty"
                description="Import notes in Vault & Notes to visualize both explicit [[wikilinks]] and AI-discovered semantic connections."
                action={
                  <Button size="sm" asChild>
                    <Link href="/notes">Go to Vault &amp; Notes</Link>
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

        {/* Right Graph Inspector */}
        <aside className="themed-scroll hidden w-[296px] shrink-0 overflow-y-auto border-l border-border bg-surface/35 p-4 lg:block">
          {!selectedNode ? (
            <div className="space-y-4 text-xs">
              <div>
                <div className="font-semibold text-foreground">Graph Inspector</div>
                <p className="mt-1 leading-relaxed text-muted-foreground">
                  Click any node to inspect its tags, direct <code>[[wikilinks]]</code>, and
                  AI-discovered semantic neighbors. Drag nodes to rearrange or scroll to zoom.
                </p>
              </div>
              {graph && (
                <div className="space-y-2 rounded-md border border-border bg-background p-3">
                  <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">
                    Vault Topology
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Notes</span>
                    <span className="font-mono font-medium">{graph.stats.node_count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Edges</span>
                    <span className="font-mono font-medium">{graph.stats.edge_count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Isolated Notes</span>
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
                  <Link href={`/notes?note=${encodeURIComponent(selectedNode.id)}`}>
                    Open in Vault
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
                    Isolated note at the current similarity threshold.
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
                                Link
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
                                Both {Math.round((nb.similarity ?? 0) * 100)}%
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
    </div>
  );
}
