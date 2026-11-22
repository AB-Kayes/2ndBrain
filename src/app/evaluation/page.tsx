"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  CheckCircle2,
  Clock,
  Download,
  FlaskConical,
  GitBranch,
  Loader2,
  Lock,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ProviderBadge } from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { EmptyState, PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createEvalQuestion,
  deleteEvalQuestion,
  getEvalSummary,
  listConnections,
  listEvalQuestions,
  listGroundednessReviews,
  listNotes,
  listTimingTrials,
  lockAllEvalQuestions,
  lockEvalQuestion,
  rateConnection,
  recordTimingTrial,
  runGroundednessSample,
  runRetrievalBenchmark,
  updateGroundednessReview,
  type ClaimVerdict,
  type ConnectionItem,
  type EvalCategory,
  type EvalClaim,
  type EvalGroundednessReview,
  type EvalQuestion,
  type EvalSummaryPayload,
  type EvalTimingTrial,
  type NoteSummary,
} from "@/lib/api";
import { cn } from "@/lib/utils";

function pct(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return `${Math.round(val * 100)}%`;
}

export default function EvaluationLabPage() {
  const [summary, setSummary] = useState<EvalSummaryPayload | null>(null);
  const [questions, setQuestions] = useState<EvalQuestion[]>([]);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [reviews, setReviews] = useState<EvalGroundednessReview[]>([]);
  const [connections, setConnections] = useState<ConnectionItem[]>([]);
  const [trials, setTrials] = useState<EvalTimingTrial[]>([]);
  const [loading, setLoading] = useState(true);

  // Compact inline benchmark question form inside Retrieval tab
  const [showAddForm, setShowAddForm] = useState(false);
  const [newQText, setNewQText] = useState("");
  const [newQCategory, setNewQCategory] = useState<EvalCategory>("conceptual");
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [lockOnCreate, setLockOnCreate] = useState(false);
  const [creatingQ, setCreatingQ] = useState(false);

  // Benchmark & groundedness busy states
  const [runningRetrieval, setRunningRetrieval] = useState(false);
  const [groundQuestionId, setGroundQuestionId] = useState<string>("");
  const [runningGround, setRunningGround] = useState(false);
  const [savingReviewId, setSavingReviewId] = useState<string | null>(null);
  const [localClaimsByReview, setLocalClaimsByReview] = useState<Record<string, EvalClaim[]>>({});

  // Paired stopwatch state
  const [timingQId, setTimingQId] = useState<string>("");
  const [manualSec, setManualSec] = useState(0);
  const [aiSec, setAiSec] = useState(0);
  const [activeTimer, setActiveTimer] = useState<"manual" | "ai" | null>(null);
  const [manualFound, setManualFound] = useState(true);
  const [aiFound, setAiFound] = useState(true);
  const [savingTrial, setSavingTrial] = useState(false);
  const timerStartRef = useRef<number>(0);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sum, qs, ns, revs, conns, trs] = await Promise.all([
        getEvalSummary(),
        listEvalQuestions(),
        listNotes({ limit: 200 }),
        listGroundednessReviews(),
        listConnections({ threshold: 0.38, recompute: false, limit: 60 }),
        listTimingTrials(),
      ]);
      setSummary(sum);
      setQuestions(qs.items);
      setNotes(ns.items);
      setReviews(revs.items);
      setConnections(conns.items);
      setTrials(trs.items);

      const claimDrafts: Record<string, EvalClaim[]> = {};
      for (const r of revs.items) claimDrafts[r.id] = r.claims;
      setLocalClaimsByReview(claimDrafts);

      if (qs.items.length > 0) {
        setGroundQuestionId((prev) => prev || qs.items[0].id);
        setTimingQId((prev) => prev || qs.items[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load Evaluation Lab");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Precision 100ms stopwatch ticker
  useEffect(() => {
    if (!activeTimer) return;
    timerStartRef.current = performance.now();
    const baseVal = activeTimer === "manual" ? manualSec : aiSec;
    const handle = setInterval(() => {
      const elapsed = (performance.now() - timerStartRef.current) / 1000;
      const rounded = Math.round((baseVal + elapsed) * 10) / 10;
      if (activeTimer === "manual") setManualSec(rounded);
      else setAiSec(rounded);
    }, 100);
    return () => clearInterval(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTimer]);

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQText.trim()) return;
    setCreatingQ(true);
    try {
      await createEvalQuestion({
        question: newQText.trim(),
        category: newQCategory,
        expected_note_ids: newQCategory === "out_of_vault" ? [] : selectedNoteIds,
        lock_immediately: lockOnCreate,
      });
      toast.success("Added evaluation benchmark question.");
      setNewQText("");
      setSelectedNoteIds([]);
      setShowAddForm(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create question");
    } finally {
      setCreatingQ(false);
    }
  };

  const handleLockQuestion = async (id: string) => {
    try {
      await lockEvalQuestion(id);
      toast.success("Ground truth locked (pre-registered).");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lock failed");
    }
  };

  const handleLockAll = async () => {
    try {
      const res = await lockAllEvalQuestions();
      toast.success(`Locked ${res.locked_count} questions (${res.skipped_count} missing notes).`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Lock-all failed");
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    try {
      await deleteEvalQuestion(id);
      toast.success("Deleted evaluation question.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleRunRetrieval = async () => {
    setRunningRetrieval(true);
    try {
      const run = await runRetrievalBenchmark({ locked_only: true, top_k: 10 });
      toast.success(
        `Evaluated ${run.question_count} locked questions: Semantic MRR ${pct(run.metrics.semantic.mrr)} vs Keyword MRR ${pct(run.metrics.keyword.mrr)}.`
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Retrieval benchmark failed");
    } finally {
      setRunningRetrieval(false);
    }
  };

  const handleRunGroundedness = async () => {
    if (!groundQuestionId) return;
    setRunningGround(true);
    try {
      await runGroundednessSample({ eval_question_id: groundQuestionId });
      toast.success("Generated RAG answer & extracted atomic claims for human review.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Groundedness run failed");
    } finally {
      setRunningGround(false);
    }
  };

  const handleClaimVerdict = (reviewId: string, claimId: string, verdict: ClaimVerdict) => {
    setLocalClaimsByReview((prev) => ({
      ...prev,
      [reviewId]: (prev[reviewId] ?? []).map((c) =>
        c.id === claimId ? { ...c, verdict } : c
      ),
    }));
  };

  const handleSaveReview = async (reviewId: string) => {
    const claims = localClaimsByReview[reviewId];
    if (!claims) return;
    setSavingReviewId(reviewId);
    try {
      await updateGroundednessReview(reviewId, { claims });
      toast.success("Saved human claim verdicts.");
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save verdicts");
    } finally {
      setSavingReviewId(null);
    }
  };

  const handleRateStratumConnection = async (connId: string, rating: number) => {
    try {
      await rateConnection(connId, rating);
      toast.success(`Rated connection ${rating}/5.`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rating failed");
    }
  };

  const handleSaveTrial = async () => {
    if (!timingQId) return;
    setActiveTimer(null);
    setSavingTrial(true);
    try {
      const q = questions.find((item) => item.id === timingQId);
      await recordTimingTrial({
        eval_question_id: timingQId,
        manual_seconds: manualSec,
        ai_seconds: aiSec,
        order_used: q?.assigned_timing_order,
        manual_found: manualFound,
        ai_found: aiFound,
      });
      toast.success("Recorded paired timing trial.");
      setManualSec(0);
      setAiSec(0);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save timing trial");
    } finally {
      setSavingTrial(false);
    }
  };

  const handleExportReport = () => {
    if (!summary) return;
    const payload = {
      summary,
      questions,
      groundedness_reviews: reviews,
      timing_trials: trials,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `second-brain-section5-eval-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const retrievalChartData = useMemo(() => {
    const run = summary?.latest_retrieval_run;
    if (!run) return [];
    const s = run.metrics.semantic;
    const k = run.metrics.keyword;
    return [
      { metric: "Hit@5", Semantic: Math.round(s.hit_at_5 * 100), Keyword: Math.round(k.hit_at_5 * 100) },
      { metric: "Hit@10", Semantic: Math.round(s.hit_at_10 * 100), Keyword: Math.round(k.hit_at_10 * 100) },
      { metric: "Recall@5", Semantic: Math.round(s.recall_at_5 * 100), Keyword: Math.round(k.recall_at_5 * 100) },
      { metric: "Recall@10", Semantic: Math.round(s.recall_at_10 * 100), Keyword: Math.round(k.recall_at_10 * 100) },
      { metric: "MRR", Semantic: Math.round(s.mrr * 100), Keyword: Math.round(k.mrr * 100) },
    ];
  }, [summary]);

  const stratumChartData = useMemo(() => {
    if (!summary) return [];
    return (["high", "medium", "borderline"] as const).map((st) => ({
      stratum: st.charAt(0).toUpperCase() + st.slice(1),
      MeanRating: summary.connections.by_stratum[st].mean_rating ?? 0,
      RatedCount: summary.connections.by_stratum[st].rated_count,
    }));
  }, [summary]);

  const timingChartData = useMemo(
    () =>
      trials.slice(0, 15).map((t, idx) => ({
        trial: `Q${idx + 1}`,
        Manual: t.manual_seconds,
        AI: t.ai_seconds,
      })),
    [trials]
  );

  const selectedTimingQ = questions.find((q) => q.id === timingQId) ?? null;

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Section 5 Evaluation Protocol"
        title="Evaluation Lab"
        description="Benchmark Semantic vs. FTS5 retrieval (Hit@5/10, Recall, MRR), audit atomic claim groundedness, rate stratified connections, and time paired manual vs. AI lookups."
        icon={FlaskConical}
        actions={
          <Button
            size="sm"
            variant="outline"
            disabled={!summary}
            onClick={handleExportReport}
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON Report
          </Button>
        }
      />

      <div className="mx-auto w-full max-w-6xl space-y-6 px-5 py-6 md:px-7">
        {/* Executive Scorecard Strip */}
        {loading || !summary ? (
          <Skeleton className="h-24 w-full rounded-lg" />
        ) : (
          <div className="grid divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            <div className="p-4">
              <div className="text-xs text-muted-foreground">Pre-Locked Questions</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold">
                {summary.benchmark.locked_questions} / {summary.benchmark.total_questions}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                Target: 15–20 ({summary.benchmark.out_of_vault_questions} out-of-vault)
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-muted-foreground">Retrieval MRR (Sem vs KW)</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-primary">
                {summary.latest_retrieval_run
                  ? `${pct(summary.latest_retrieval_run.metrics.semantic.mrr)} vs ${pct(summary.latest_retrieval_run.metrics.keyword.mrr)}`
                  : "Not run"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {summary.latest_retrieval_run
                  ? `Hit@5: ${pct(summary.latest_retrieval_run.metrics.semantic.hit_at_5)} vs ${pct(summary.latest_retrieval_run.metrics.keyword.hit_at_5)}`
                  : "Lock questions & run benchmark"}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-muted-foreground">Human Claim Groundedness</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold text-success">
                {pct(summary.groundedness.supported_rate)}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {summary.groundedness.reviewed_claims} claims · refusal{" "}
                {pct(summary.groundedness.out_of_vault_refusal_rate)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-muted-foreground">Mean Time Saved (Paired)</div>
              <div className="mt-1.5 font-mono text-2xl font-semibold">
                {summary.timing.percent_time_saved !== null
                  ? `${summary.timing.percent_time_saved}%`
                  : "—"}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {summary.timing.trial_count} trials ({summary.timing.manual_first_count}M /{" "}
                {summary.timing.ai_first_count}A order)
              </div>
            </div>
          </div>
        )}

        {/* 4 Streamlined Section 5 Tabs */}
        <Tabs defaultValue="retrieval" className="w-full">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="retrieval" className="text-xs">
              1. Retrieval &amp; Queries ({questions.length})
            </TabsTrigger>
            <TabsTrigger value="groundedness" className="text-xs">
              2. Groundedness ({reviews.length})
            </TabsTrigger>
            <TabsTrigger value="connections" className="text-xs">
              3. Connections
            </TabsTrigger>
            <TabsTrigger value="timing" className="text-xs">
              4. Time Saved ({trials.length})
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Retrieval Metrics + Inline Pre-Locked Benchmark Dataset */}
          <TabsContent value="retrieval" className="mt-4 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 p-4">
              <div className="text-xs">
                <div className="font-semibold text-foreground">
                  Semantic vs. FTS5 Retrieval Benchmark
                </div>
                <div className="text-muted-foreground">
                  Evaluates locked in-vault questions on Hit@5, Hit@10, Recall@5, Recall@10, and
                  MRR.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAddForm((v) => !v)}
                >
                  {showAddForm ? (
                    <>
                      <X className="h-3.5 w-3.5" />
                      Close Form
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" />
                      Add Question
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={questions.length === 0 || questions.every((q) => q.is_locked)}
                  onClick={() => void handleLockAll()}
                >
                  <Lock className="h-3.5 w-3.5" />
                  Lock All
                </Button>
                <Button
                  size="sm"
                  disabled={runningRetrieval}
                  onClick={() => void handleRunRetrieval()}
                >
                  {runningRetrieval ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  Run Benchmark
                </Button>
              </div>
            </div>

            {/* Collapsible Compact Add-Question Form */}
            {showAddForm && (
              <form
                onSubmit={handleCreateQuestion}
                className="space-y-3 rounded-lg border border-primary/35 bg-card p-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold">Register Pre-Locked Benchmark Question</h3>
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    Auto-balances manual_first / ai_first order
                  </span>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <Label htmlFor="eval-q" className="text-xs">
                      Question
                    </Label>
                    <Input
                      id="eval-q"
                      required
                      value={newQText}
                      onChange={(e) => setNewQText(e.target.value)}
                      placeholder="e.g. How do versioned hashes keep ChromaDB search consistent during edits?"
                      className="mt-1 h-8 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="text-xs">Category</Label>
                    <Select
                      value={newQCategory}
                      onValueChange={(v) => setNewQCategory(v as EvalCategory)}
                    >
                      <SelectTrigger className="mt-1 h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="conceptual">Conceptual</SelectItem>
                        <SelectItem value="paraphrase">Paraphrase / Synonym</SelectItem>
                        <SelectItem value="factual">Factual Lookup</SelectItem>
                        <SelectItem value="multi_note">Multi-Note Synthesis</SelectItem>
                        <SelectItem value="out_of_vault">Out-of-Vault (Expect Refusal)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {newQCategory !== "out_of_vault" && (
                  <div>
                    <Label className="text-xs">
                      Expected Ground-Truth Source Notes ({selectedNoteIds.length} selected)
                    </Label>
                    <div className="themed-scroll mt-1 max-h-32 space-y-1 overflow-y-auto rounded-md border border-border bg-surface/50 p-2">
                      {notes.length === 0 ? (
                        <div className="p-2 text-xs text-muted-foreground">
                          Import notes in the Workspace first to select ground-truth targets.
                        </div>
                      ) : (
                        notes.map((n) => {
                          const checked = selectedNoteIds.includes(n.id);
                          return (
                            <label
                              key={n.id}
                              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-accent"
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(c) => {
                                  setSelectedNoteIds((prev) =>
                                    c ? [...prev, n.id] : prev.filter((id) => id !== n.id)
                                  );
                                }}
                              />
                              <span className="truncate font-medium">{n.title}</span>
                              <span className="ml-auto truncate font-mono text-[10.5px] text-muted-foreground">
                                {n.relative_path}
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox
                      checked={lockOnCreate}
                      onCheckedChange={(c) => setLockOnCreate(Boolean(c))}
                    />
                    Lock ground truth immediately
                  </label>
                  <Button type="submit" size="xs" disabled={creatingQ}>
                    {creatingQ ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    Save Question
                  </Button>
                </div>
              </form>
            )}

            {/* Latest Benchmark Chart + Per-Query Ranks */}
            {summary?.latest_retrieval_run && (
              <>
                <div className="rounded-lg border border-border bg-card p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">
                      Semantic vs. Keyword Comparison (%, n ={" "}
                      {summary.latest_retrieval_run.question_count})
                    </span>
                    <span className="font-mono text-muted-foreground">
                      Avg Latency: Semantic{" "}
                      {summary.latest_retrieval_run.metrics.semantic.avg_latency_ms} ms · Keyword{" "}
                      {summary.latest_retrieval_run.metrics.keyword.avg_latency_ms} ms
                    </span>
                  </div>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={retrievalChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                        <XAxis dataKey="metric" tick={{ fontSize: 12 }} />
                        <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="Semantic" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="Keyword" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Evaluated Question</TableHead>
                        <TableHead>Sem Rank</TableHead>
                        <TableHead>KW Rank</TableHead>
                        <TableHead>Sem Recall@10</TableHead>
                        <TableHead>KW Recall@10</TableHead>
                        <TableHead className="text-right">Sem / KW ms</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.latest_retrieval_run.details.map((d) => (
                        <TableRow key={d.question_id}>
                          <TableCell className="max-w-sm whitespace-normal text-xs font-medium">
                            {d.question}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-primary">
                            {d.semantic.first_relevant_rank
                              ? `#${d.semantic.first_relevant_rank}`
                              : "Miss"}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-muted-foreground">
                            {d.keyword.first_relevant_rank
                              ? `#${d.keyword.first_relevant_rank}`
                              : "Miss"}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {pct(d.semantic.recall_at_10)}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {pct(d.keyword.recall_at_10)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs text-muted-foreground">
                            {d.semantic.latency_ms.toFixed(1)} / {d.keyword.latency_ms.toFixed(1)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}

            {/* Registered Pre-Locked Questions Table */}
            <div className="space-y-2.5">
              <SectionLabel>Benchmark Question Set ({questions.length})</SectionLabel>
              {questions.length === 0 ? (
                <EmptyState
                  icon={FlaskConical}
                  title="No benchmark questions registered yet"
                  description="Click 'Add Question' above to register 15–20 diverse queries covering conceptual, paraphrase, factual, multi-note, and out-of-vault cases, then lock ground truth."
                />
              ) : (
                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Question</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Ground Truth</TableHead>
                        <TableHead>Order</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {questions.map((q) => (
                        <TableRow key={q.id}>
                          <TableCell className="max-w-xs whitespace-normal text-xs font-medium">
                            {q.question}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[10px]">
                              {q.category}
                            </Badge>
                          </TableCell>
                          <TableCell className="max-w-[200px] whitespace-normal text-[11px] text-muted-foreground">
                            {q.category === "out_of_vault"
                              ? "Expect refusal"
                              : q.expected_notes.map((n) => n.title).join(", ") || "None"}
                          </TableCell>
                          <TableCell className="font-mono text-[11px] text-muted-foreground">
                            {q.assigned_timing_order}
                          </TableCell>
                          <TableCell>
                            {q.is_locked ? (
                              <Badge variant="success" className="gap-1 text-[10px]">
                                <Lock className="h-2.5 w-2.5" />
                                Locked
                              </Badge>
                            ) : (
                              <Badge variant="warning" className="text-[10px]">
                                Draft
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {!q.is_locked && (
                                <Button
                                  size="xs"
                                  variant="outline"
                                  onClick={() => void handleLockQuestion(q.id)}
                                >
                                  Lock
                                </Button>
                              )}
                              <ConfirmAction
                                title="Delete evaluation question?"
                                description="This removes the question and any linked timing trials."
                                confirmLabel="Delete"
                                onConfirm={() => handleDeleteQuestion(q.id)}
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
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </TabsContent>

          {/* TAB 2: Human-Authoritative Claim Verification & Groundedness */}
          <TabsContent value="groundedness" className="mt-4 space-y-5">
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface/50 p-4 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Label className="text-xs">Select Benchmark Question to Audit</Label>
                <Select value={groundQuestionId} onValueChange={setGroundQuestionId}>
                  <SelectTrigger className="mt-1 h-8.5 bg-background text-xs">
                    <SelectValue placeholder="Choose a question…" />
                  </SelectTrigger>
                  <SelectContent>
                    {questions.map((q) => (
                      <SelectItem key={q.id} value={q.id} className="text-xs">
                        [{q.category}] {q.question}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                size="sm"
                disabled={!groundQuestionId || runningGround}
                onClick={() => void handleRunGroundedness()}
              >
                {runningGround ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                Run RAG &amp; Extract Claims
              </Button>
            </div>

            {reviews.length === 0 ? (
              <EmptyState
                icon={ShieldCheck}
                title="No groundedness audits yet"
                description="Run RAG on any in-vault or out-of-vault question above to inspect citations and grade each atomic claim as supported, unsupported, uncited, or unverifiable."
              />
            ) : (
              <div className="space-y-4">
                {reviews.map((rev) => {
                  const claims = localClaimsByReview[rev.id] ?? rev.claims;
                  return (
                    <div
                      key={rev.id}
                      className="overflow-hidden rounded-lg border border-border bg-card"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/40 px-4 py-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">{rev.question}</span>
                          {rev.expected_refusal && (
                            <Badge variant={rev.refusal_correct ? "success" : "destructive"}>
                              Out-of-Vault: {rev.refused ? "Refused Correctly" : "Failed to Refuse"}
                            </Badge>
                          )}
                          {rev.groundedness_rate !== null && (
                            <Badge variant="info" className="font-mono">
                              Groundedness: {pct(rev.groundedness_rate)}
                            </Badge>
                          )}
                        </div>
                        <ProviderBadge
                          provider={rev.provider_used}
                          model={rev.model_used}
                          isLocalOnly={rev.provider_used === "ollama"}
                        />
                      </div>

                      <div className="space-y-3 p-4 text-xs">
                        {rev.refused ? (
                          <div className="rounded-md border border-border bg-surface/60 p-3 text-muted-foreground">
                            {rev.answer}
                          </div>
                        ) : (
                          <>
                            <div className="space-y-2">
                              {claims.map((claim, idx) => (
                                <div
                                  key={claim.id}
                                  className="flex flex-col gap-2 rounded-md border border-border bg-surface/40 p-3 md:flex-row md:items-center md:justify-between"
                                >
                                  <div className="min-w-0 flex-1">
                                    <span className="mr-1.5 font-mono text-[10.5px] text-muted-foreground">
                                      C{idx + 1}.
                                    </span>
                                    <span>{claim.text}</span>
                                  </div>
                                  <div className="flex shrink-0 flex-wrap gap-1">
                                    {(
                                      [
                                        "supported",
                                        "unsupported",
                                        "uncited",
                                        "unverifiable",
                                      ] as const
                                    ).map((verdict) => (
                                      <button
                                        key={verdict}
                                        type="button"
                                        onClick={() => handleClaimVerdict(rev.id, claim.id, verdict)}
                                        className={cn(
                                          "rounded border px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors",
                                          claim.verdict === verdict
                                            ? verdict === "supported"
                                              ? "border-success bg-success text-success-foreground"
                                              : verdict === "unsupported"
                                                ? "border-destructive bg-destructive text-destructive-foreground"
                                                : "border-warning bg-warning text-warning-foreground"
                                            : "border-border bg-background text-muted-foreground hover:text-foreground"
                                        )}
                                      >
                                        {verdict}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="flex items-center justify-between pt-1">
                              <div className="flex flex-wrap gap-1.5">
                                {rev.citations.map((c) => (
                                  <Link
                                    key={c.chunk_id}
                                    href={`/?note=${encodeURIComponent(c.note_id)}&chunk=${c.chunk_index}`}
                                    className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[10.5px] text-primary hover:underline"
                                  >
                                    [{c.index}] {c.title}
                                  </Link>
                                ))}
                              </div>
                              <Button
                                size="xs"
                                disabled={savingReviewId === rev.id}
                                onClick={() => void handleSaveReview(rev.id)}
                              >
                                {savingReviewId === rev.id ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <CheckCircle2 className="h-3 w-3" />
                                )}
                                Save Verdicts
                              </Button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* TAB 3: Stratified Connection Relevance Queue */}
          <TabsContent value="connections" className="mt-4 space-y-5">
            {summary && (
              <div className="rounded-lg border border-border bg-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">
                    Mean Connection Rating (1–5) by Similarity Stratum
                  </span>
                  <span className="font-mono text-muted-foreground">
                    Overall mean: {summary.connections.mean_rating ?? "—"} / 5 · Helpful (≥4):{" "}
                    {pct(summary.connections.helpful_rate)}
                  </span>
                </div>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={stratumChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="stratum" tick={{ fontSize: 12 }} />
                      <YAxis domain={[0, 5]} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar
                        dataKey="MeanRating"
                        name="Mean Rating (1-5)"
                        fill="#4f46e5"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {connections.length === 0 ? (
              <EmptyState
                icon={GitBranch}
                title="No discovered connections to rate yet"
                description="Visit Discover → Connections to compute semantic pairs across your notes, then rate samples from high, medium, and borderline strata here."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/discover?tab=connections">Open Discover</Link>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {connections.slice(0, 20).map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                        <span>{c.note_a.title}</span>
                        <span className="text-muted-foreground">↔</span>
                        <span>{c.note_b.title}</span>
                        <Badge variant="outline" className="font-mono text-[10px] capitalize">
                          {c.stratum} · {Math.round(c.similarity * 100)}%
                        </Badge>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (c.user_rating ?? 0) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => void handleRateStratumConnection(c.id, star)}
                            className={cn(
                              "rounded p-1 hover:bg-accent",
                              active ? "text-warning" : "text-muted-foreground/40"
                            )}
                          >
                            <Star className="h-3.5 w-3.5" fill={active ? "currentColor" : "none"} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* TAB 4: Randomized Paired Time-Saved Study */}
          <TabsContent value="timing" className="mt-4 space-y-5">
            <div className="space-y-4 rounded-lg border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    Randomized Paired Stopwatch (Manual vs. AI Second Brain)
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Follow the question&apos;s pre-assigned crossover order to avoid memorization
                    bias.
                  </p>
                </div>
                {selectedTimingQ && (
                  <Badge variant="info" className="font-mono text-[11px]">
                    Assigned Order:{" "}
                    {selectedTimingQ.assigned_timing_order === "manual_first"
                      ? "1. Manual → 2. AI"
                      : "1. AI → 2. Manual"}
                  </Badge>
                )}
              </div>

              <div>
                <Label className="text-xs">Benchmark Question</Label>
                <Select
                  value={timingQId}
                  onValueChange={(v) => {
                    setTimingQId(v);
                    setActiveTimer(null);
                    setManualSec(0);
                    setAiSec(0);
                  }}
                >
                  <SelectTrigger className="mt-1 h-8.5 text-xs">
                    <SelectValue placeholder="Select a benchmark question…" />
                  </SelectTrigger>
                  <SelectContent>
                    {questions.map((q) => (
                      <SelectItem key={q.id} value={q.id} className="text-xs">
                        [{q.assigned_timing_order}] {q.question}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {(selectedTimingQ?.assigned_timing_order === "ai_first"
                  ? (["ai", "manual"] as const)
                  : (["manual", "ai"] as const)
                ).map((mode, stepIdx) => {
                  const isManual = mode === "manual";
                  const val = isManual ? manualSec : aiSec;
                  const running = activeTimer === mode;
                  return (
                    <div
                      key={mode}
                      className="space-y-3 rounded-lg border border-border bg-surface/50 p-4"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">
                          Step {stepIdx + 1}: {isManual ? "Manual Search" : "AI Second Brain"}
                        </span>
                        <span className="font-mono text-base font-semibold text-primary">
                          {val.toFixed(1)} s
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="xs"
                          variant={running ? "destructive" : "default"}
                          onClick={() => setActiveTimer(running ? null : mode)}
                        >
                          {running ? (
                            <>
                              <Square className="h-3 w-3" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" />
                              Start
                            </>
                          )}
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            if (running) setActiveTimer(null);
                            if (isManual) setManualSec(0);
                            else setAiSec(0);
                          }}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </Button>
                        <Input
                          type="number"
                          step="0.1"
                          min="0"
                          value={val}
                          onChange={(e) => {
                            const num = Number(e.target.value) || 0;
                            if (isManual) setManualSec(num);
                            else setAiSec(num);
                          }}
                          className="ml-auto h-7 w-20 bg-background font-mono text-xs"
                        />
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <Checkbox
                          checked={isManual ? manualFound : aiFound}
                          onCheckedChange={(c) =>
                            isManual ? setManualFound(Boolean(c)) : setAiFound(Boolean(c))
                          }
                        />
                        Located correct source note(s)
                      </label>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!timingQId || savingTrial || (manualSec === 0 && aiSec === 0)}
                  onClick={() => void handleSaveTrial()}
                >
                  {savingTrial ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                  Record Paired Trial
                </Button>
              </div>
            </div>

            {trials.length > 0 && (
              <div className="rounded-lg border border-border bg-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold">Manual vs. AI Completion Time (seconds)</span>
                  <span className="font-mono text-muted-foreground">
                    Mean Manual {summary?.timing.mean_manual_seconds}s vs AI{" "}
                    {summary?.timing.mean_ai_seconds}s (Saved{" "}
                    {summary?.timing.mean_seconds_saved}s /{" "}
                    {summary?.timing.percent_time_saved ?? 0}%)
                  </span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={timingChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis dataKey="trial" tick={{ fontSize: 12 }} />
                      <YAxis unit="s" tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="Manual" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="AI" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
