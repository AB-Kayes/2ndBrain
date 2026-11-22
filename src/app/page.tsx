"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Database,
  FileText,
  FlaskConical,
  GitBranch,
  Layers,
  Lock,
  MessageSquareText,
  Network,
  Search,
  Sparkles,
} from "lucide-react";
import { PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import {
  getBackendHealth,
  getSystemStats,
  type HealthPayload,
  type SystemStatsPayload,
} from "@/lib/api";

const WORKSPACE_MODULES = [
  {
    href: "/notes",
    icon: FileText,
    title: "Vault & Notes",
    phase: "API Ready · UI Phase 3",
    desc: "Managed Markdown workspace, Obsidian 3-hash safe sync, PDF/TXT import, and versioned re-indexing.",
  },
  {
    href: "/search",
    icon: Search,
    title: "Search Compare",
    phase: "API Ready · UI Phase 3",
    desc: "Side-by-side ChromaDB semantic similarity vs. SQLite FTS5 BM25 keyword search.",
  },
  {
    href: "/ask",
    icon: MessageSquareText,
    title: "Ask AI (RAG)",
    phase: "Phase 2–3",
    desc: "Streaming grounded answers with clickable [1] chunk citations and strict evidence refusal.",
  },
  {
    href: "/connections",
    icon: GitBranch,
    title: "Connections",
    phase: "Phase 4",
    desc: "Discover hidden semantic relationships between notes that are not yet linked with [[wikilinks]].",
  },
  {
    href: "/insights",
    icon: Sparkles,
    title: "Insights",
    phase: "Phase 4",
    desc: "Cross-note topic clusters and synthesized knowledge summaries with source citations.",
  },
  {
    href: "/graph",
    icon: Network,
    title: "Graph View",
    phase: "Phase 4",
    desc: "Interactive 2D vault graph combining solid [[wikilinks]] with dashed semantic similarity edges.",
  },
];

export default function DashboardPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [stats, setStats] = useState<SystemStatsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getBackendHealth(), getSystemStats().catch(() => null)])
      .then(([h, s]) => {
        setHealth(h);
        setStats(s);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to reach backend")
      );
  }, []);

  const isOnline = health?.status === "ok";

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Local Knowledge Workspace"
        title="Second Brain Overview"
        description="Versioned local semantic index backed by SQLite FTS5, ChromaDB, and local sentence-transformer embeddings."
        meta={
          isOnline
            ? `FastAPI :${health?.backend_port ?? 8001} · ${health?.environment ?? "development"}`
            : error ?? "Connecting to local engine…"
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-8 px-5 py-6 md:px-7">
        {/* Live Metrics Strip — Flat Architectural Bordered Cells */}
        <section>
          <SectionLabel>Vault Telemetry</SectionLabel>
          <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Vault Notes</span>
                <FileText className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tracking-tight">
                {stats ? stats.total_notes : "—"}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {stats
                  ? `${stats.indexed_notes} indexed · ${stats.pending_notes} pending`
                  : "Waiting for stats…"}
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Indexed Chunks</span>
                <Layers className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tracking-tight">
                {stats ? stats.total_chunks : "—"}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {stats
                  ? `${stats.vector_chunk_count} vectors · ${stats.embedding_dimensions}d cosine`
                  : "ChromaDB local store"}
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Knowledge Graph Links</span>
                <Database className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold tracking-tight">
                {stats ? stats.total_wikilinks : "—"}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {stats
                  ? `${stats.total_tags} tags · ${stats.total_words.toLocaleString()} words`
                  : "Tags & [[wikilinks]]"}
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Privacy & Engine</span>
                <Lock className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-base font-semibold tracking-tight">
                  {health?.privacy_mode === "local_only" ? "Local Only" : "Cloud Allowed"}
                </span>
                <Badge variant={isOnline ? "success" : "destructive"} className="text-[10px]">
                  {isOnline ? "Online" : error ? "Offline" : "Checking"}
                </Badge>
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {stats?.embedding_model.split("/").pop() ?? "all-MiniLM-L6-v2"} local embeddings
              </div>
            </div>
          </div>
        </section>

        {/* Workspace Modules Grid */}
        <section>
          <SectionLabel
            action={
              <span className="font-mono text-[11px] text-muted-foreground">
                Press ⌘K to jump
              </span>
            }
          >
            Workspace Views
          </SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {WORKSPACE_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <Link
                  key={mod.href}
                  href={mod.href}
                  className="group flex flex-col justify-between rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-surface/70"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4 text-primary" />
                        <span className="text-sm font-semibold text-foreground">
                          {mod.title}
                        </span>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {mod.desc}
                    </p>
                  </div>
                  <div className="mt-3 pt-2 border-t border-border/60 font-mono text-[10.5px] text-muted-foreground">
                    {mod.phase}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Evaluation & Architecture Strip */}
        <section className="rounded-lg border border-border bg-surface/50 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <div>
                <div className="text-sm font-medium text-foreground">
                  Phase 1 Knowledge Infrastructure Active
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Versioned ChromaDB indexing, SQLite FTS5 keyword retrieval, and 3-hash Obsidian
                  sync are verified. Next milestone: Phase 2 LLM Gateway &amp; Grounded RAG.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-muted-foreground">
              <span className="rounded border border-border bg-background px-2 py-1">
                SQLite WAL + FTS5
              </span>
              <span className="rounded border border-border bg-background px-2 py-1">
                ChromaDB Cosine
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
