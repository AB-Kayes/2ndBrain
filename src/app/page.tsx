"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Database,
  FileText,
  GitBranch,
  Layers,
  Lock,
  MessageSquareText,
  Network,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  FileTypeBadge,
  IndexStatusBadge,
  PrivacyBadge,
  ProviderBadge,
  SyncStatusBadge,
} from "@/components/secondbrain/badges";
import { IngestDialog } from "@/components/secondbrain/ingest-tabs";
import { EmptyState, PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
import { StatCard } from "@/components/secondbrain/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  getBackendHealth,
  getSystemStats,
  listNotes,
  listRagHistory,
  reconcileIndex,
  type HealthPayload,
  type NoteSummary,
  type RAGAnswerResponse,
  type SystemStatsPayload,
} from "@/lib/api";

const WORKSPACE_MODULES = [
  {
    href: "/notes",
    icon: FileText,
    title: "Vault & Notes",
    desc: "3-pane Obsidian explorer, Markdown editor, backlinks, and safe 3-hash sync.",
  },
  {
    href: "/search",
    icon: Search,
    title: "Search Compare",
    desc: "Side-by-side ChromaDB semantic similarity vs. SQLite FTS5 keyword search.",
  },
  {
    href: "/ask",
    icon: MessageSquareText,
    title: "Ask AI (RAG)",
    desc: "Streaming grounded Q&A with clickable [1] chunk citations and strict refusal.",
  },
  {
    href: "/connections",
    icon: GitBranch,
    title: "Connections",
    desc: "Hidden semantic note links without explicit [[wikilinks]], plus on-demand explanations & ratings.",
  },
  {
    href: "/insights",
    icon: Sparkles,
    title: "Insights",
    desc: "Agglomerative topic clusters and cited cross-note synthesis summaries.",
  },
  {
    href: "/graph",
    icon: Network,
    title: "Graph View",
    desc: "Interactive 2D vault graph combining solid [[wikilinks]] and dashed semantic edges.",
  },
];

export default function DashboardPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [stats, setStats] = useState<SystemStatsPayload | null>(null);
  const [recentNotes, setRecentNotes] = useState<NoteSummary[]>([]);
  const [recentQa, setRecentQa] = useState<RAGAnswerResponse[]>([]);
  const [reconciling, setReconciling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [h, s, notesRes, histRes] = await Promise.all([
        getBackendHealth(),
        getSystemStats(),
        listNotes({ limit: 8 }),
        listRagHistory(5),
      ]);
      setHealth(h);
      setStats(s);
      setRecentNotes(notesRes.items);
      setRecentQa(histRes.items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reach backend");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      const report = await reconcileIndex();
      toast.success(
        `Reconciled vault: ${report.reindexed_notes} reindexed, ${report.registered_orphan_files} orphans registered, ${report.purged_orphan_chunks} stale chunks purged.`
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reconciliation failed");
    } finally {
      setReconciling(false);
    }
  };

  const isOnline = health?.status === "ok";

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Local Knowledge Workspace"
        title="Second Brain Overview"
        description="Versioned local semantic index backed by SQLite FTS5, ChromaDB, and privacy-enforced grounded RAG."
        actions={
          <>
            <IngestDialog
              onComplete={() => void loadAll()}
              trigger={
                <Button size="sm">
                  <Upload className="h-3.5 w-3.5" />
                  Import / Sync
                </Button>
              }
            />
            <Button size="sm" variant="outline" asChild>
              <Link href="/ask">
                <MessageSquareText className="h-3.5 w-3.5" />
                Ask AI
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={reconciling}
              onClick={handleReconcile}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${reconciling ? "animate-spin" : ""}`} />
              Reconcile
            </Button>
          </>
        }
        meta={
          isOnline
            ? `FastAPI :${health?.backend_port ?? 8001} · ${stats?.embedding_model.split("/").pop() ?? "all-MiniLM-L6-v2"}`
            : error ?? "Connecting…"
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-8 px-5 py-6 md:px-7">
        {/* Live Telemetry Strip */}
        <section>
          <SectionLabel
            action={
              health && <PrivacyBadge mode={health.privacy_mode} />
            }
          >
            Vault Telemetry
          </SectionLabel>
          <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <StatCard
              label="Vault Notes"
              value={stats?.total_notes}
              sublabel={
                stats
                  ? `${stats.indexed_notes} indexed · ${stats.conflict_notes} conflicts`
                  : "Loading…"
              }
              icon={FileText}
              tone={stats && stats.conflict_notes > 0 ? "warning" : "default"}
            />
            <StatCard
              label="Indexed Chunks"
              value={stats?.total_chunks}
              sublabel={
                stats
                  ? `${stats.chroma_chunks} Chroma vectors · ${stats.embedding_dimensions}d`
                  : "ChromaDB cosine"
              }
              icon={Layers}
            />
            <StatCard
              label="Wikilinks & Tags"
              value={stats?.total_wikilinks}
              sublabel={
                stats
                  ? `${stats.total_tags} unique tags · ${stats.total_words.toLocaleString()} words`
                  : "Metadata graph"
              }
              icon={Database}
            />
            <div className="p-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Engine & Privacy</span>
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
              <div className="mt-1 truncate text-xs text-muted-foreground">
                {stats?.obsidian_roots_configured
                  ? "Obsidian sync roots allowlisted"
                  : "Browser upload & paste ready"}
              </div>
            </div>
          </div>
        </section>

        {/* Recent Notes & Recent Q&A Split */}
        <section className="grid gap-6 lg:grid-cols-2">
          <div>
            <SectionLabel
              action={
                <Link
                  href="/notes"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Open Vault
                  <ArrowRight className="h-3 w-3" />
                </Link>
              }
            >
              Recent Notes
            </SectionLabel>
            {recentNotes.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="Your vault is empty"
                description="Upload Markdown/PDF/TXT files, sync an Obsidian folder, or create your first note."
                action={
                  <IngestDialog
                    defaultTab="paste"
                    onComplete={() => void loadAll()}
                    trigger={
                      <Button size="sm">
                        <Plus className="h-3.5 w-3.5" />
                        Create First Note
                      </Button>
                    }
                  />
                }
              />
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {recentNotes.map((note) => (
                  <Link
                    key={note.id}
                    href={`/notes?note=${encodeURIComponent(note.id)}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-surface/80"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13.5px] font-medium text-foreground">
                          {note.title}
                        </span>
                        <FileTypeBadge type={note.file_type} />
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                        {note.relative_path} · {note.chunk_count} chunks · {note.word_count}w
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {note.sync_status !== "managed_only" && (
                        <SyncStatusBadge status={note.sync_status} />
                      )}
                      <IndexStatusBadge status={note.index_status} />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div>
            <SectionLabel
              action={
                <Link
                  href="/ask"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Ask AI
                  <ArrowRight className="h-3 w-3" />
                </Link>
              }
            >
              Recent Grounded Q&amp;A
            </SectionLabel>
            {recentQa.length === 0 ? (
              <EmptyState
                icon={MessageSquareText}
                title="No questions asked yet"
                description="Ask grounded questions across your indexed notes with clickable [1] citations."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/ask">Start Grounded Q&amp;A</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {recentQa.map((item) => (
                  <Link
                    key={item.question_id ?? item.created_at}
                    href="/ask"
                    className="block px-4 py-3 transition-colors hover:bg-surface/80"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-1 text-[13.5px] font-medium text-foreground">
                        {item.question}
                      </span>
                      <Badge
                        variant={item.refused ? "warning" : "success"}
                        className="shrink-0 text-[10px]"
                      >
                        {item.refused ? "Refused" : `${item.citations.length} cites`}
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {item.answer}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <ProviderBadge
                        provider={item.provider_used}
                        model={item.model_used}
                        isLocalOnly={item.is_local_only}
                      />
                      <span className="font-mono text-[10.5px] text-muted-foreground">
                        {item.latency_ms.toFixed(0)} ms
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Workspace Quick Access Grid */}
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
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
