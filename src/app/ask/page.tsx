"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ProviderBadge } from "@/components/secondbrain/badges";
import { ConfirmAction } from "@/components/secondbrain/confirm-action";
import { PlatformMarkdown } from "@/components/secondbrain/markdown-renderer";
import { EmptyState } from "@/components/secondbrain/primitives";
import { openSettingsModal } from "@/components/secondbrain/settings-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  askRag,
  clearRagHistory,
  deleteRagHistoryItem,
  getNoteDetail,
  listRagHistory,
  listTags,
  streamRagAsk,
  type CitationItem,
  type RAGAnswerResponse,
  type RAGStreamErrorPayload,
  type TagCount,
} from "@/lib/api";
import { cn } from "@/lib/utils";

function AskRagInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const scopedNoteIdParam = searchParams.get("note");

  const [scopedNote, setScopedNote] = useState<{ id: string; title: string } | null>(null);
  const [question, setQuestion] = useState("");
  const [topK, setTopK] = useState("6");
  const [tag, setTag] = useState("__all__");
  const [useStreaming, setUseStreaming] = useState(true);
  const [tags, setTags] = useState<TagCount[]>([]);

  const [asking, setAsking] = useState(false);
  const [activeQuestion, setActiveQuestion] = useState("");
  const [streamedText, setStreamedText] = useState("");
  const [streamMeta, setStreamMeta] = useState<{
    provider_used: string;
    model_used: string;
    is_local_only: boolean;
    retrieval_latency_ms: number;
  } | null>(null);
  const [citations, setCitations] = useState<CitationItem[]>([]);
  const [finalAnswer, setFinalAnswer] = useState<RAGAnswerResponse | null>(null);
  const [streamError, setStreamError] = useState<RAGStreamErrorPayload | null>(null);
  const [selectedCitationIdx, setSelectedCitationIdx] = useState<number | null>(null);

  const [history, setHistory] = useState<RAGAnswerResponse[]>([]);
  const [rightTab, setRightTab] = useState<"evidence" | "history">("evidence");
  const abortRef = useRef<AbortController | null>(null);
  const evidenceCardRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (selectedCitationIdx === null || rightTab !== "evidence") return;
    const raf = requestAnimationFrame(() => {
      const target = evidenceCardRefs.current[selectedCitationIdx];
      target?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedCitationIdx, rightTab]);

  const loadMeta = useCallback(async () => {
    try {
      const [tagsRes, histRes] = await Promise.all([listTags(), listRagHistory(30)]);
      setTags(tagsRes.tags);
      setHistory(histRes.items);
    } catch {
      // Non-fatal on mount
    }
  }, []);

  useEffect(() => {
    void loadMeta();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadMeta]);

  useEffect(() => {
    if (!scopedNoteIdParam) {
      setScopedNote(null);
      return;
    }
    let cancelled = false;
    getNoteDetail(scopedNoteIdParam)
      .then((detail) => {
        if (!cancelled) setScopedNote({ id: detail.id, title: detail.title });
      })
      .catch(() => {
        if (!cancelled) setScopedNote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [scopedNoteIdParam]);

  const runAsk = async (rawQuestion: string) => {
    const cleaned = rawQuestion.trim();
    if (!cleaned || asking) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setAsking(true);
    setActiveQuestion(cleaned);
    setStreamedText("");
    setStreamMeta(null);
    setCitations([]);
    setFinalAnswer(null);
    setStreamError(null);
    setSelectedCitationIdx(null);
    setRightTab("evidence");

    const reqPayload = {
      question: cleaned,
      top_k: Number(topK),
      tag: scopedNote ? null : tag === "__all__" ? null : tag,
      note_ids: scopedNote ? [scopedNote.id] : null,
      save_history: true,
    };

    try {
      if (!useStreaming) {
        const res = await askRag(reqPayload);
        setCitations(res.citations);
        setStreamedText(res.answer);
        setFinalAnswer(res);
        setStreamMeta({
          provider_used: res.provider_used,
          model_used: res.model_used,
          is_local_only: res.is_local_only,
          retrieval_latency_ms: res.retrieval_latency_ms,
        });
        await loadMeta();
        return;
      }

      await streamRagAsk(
        reqPayload,
        {
          onCitations: (data) => {
            setCitations(data.citations);
            setStreamMeta((prev) => ({
              provider_used: prev?.provider_used ?? "",
              model_used: prev?.model_used ?? "",
              is_local_only: prev?.is_local_only ?? false,
              retrieval_latency_ms: data.retrieval_latency_ms,
            }));
          },
          onToken: (tok) => {
            setStreamedText((prev) => prev + tok.delta);
            setStreamMeta((prev) => ({
              provider_used: tok.provider_used,
              model_used: tok.model_used,
              is_local_only: tok.is_local_only,
              retrieval_latency_ms: prev?.retrieval_latency_ms ?? 0,
            }));
          },
          onDone: (done) => {
            setFinalAnswer(done);
            setStreamedText(done.answer);
            setCitations(done.citations);
            setStreamMeta({
              provider_used: done.provider_used,
              model_used: done.model_used,
              is_local_only: done.is_local_only,
              retrieval_latency_ms: done.retrieval_latency_ms,
            });
            void loadMeta();
          },
          onError: (errPayload) => {
            if (errPayload.partial_answer) {
              setStreamedText(errPayload.partial_answer);
            }
            setStreamError(errPayload);
          },
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setStreamError({
          code: "llm_error",
          detail: err instanceof Error ? err.message : "Failed to answer question",
        });
      }
    } finally {
      setAsking(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAsk(question);
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setAsking(false);
  };

  const loadFromHistory = (item: RAGAnswerResponse) => {
    setActiveQuestion(item.question);
    setQuestion(item.question);
    setStreamedText(item.answer);
    setCitations(item.citations);
    setFinalAnswer(item);
    setStreamError(null);
    setSelectedCitationIdx(null);
    setStreamMeta({
      provider_used: item.provider_used,
      model_used: item.model_used,
      is_local_only: item.is_local_only,
      retrieval_latency_ms: item.retrieval_latency_ms,
    });
    setRightTab("evidence");
  };

  const handleDeleteHistory = async (id: string) => {
    try {
      await deleteRagHistoryItem(id);
      setHistory((prev) => prev.filter((h) => h.question_id !== id));
      toast.success("Removed Q&A entry.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearRagHistory();
      setHistory([]);
      toast.success("Cleared Q&A history.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Clear failed");
    }
  };

  const displayAnswer = finalAnswer?.answer ?? streamedText;
  const displayProvider = finalAnswer?.provider_used ?? streamMeta?.provider_used ?? "";
  const displayModel = finalAnswer?.model_used ?? streamMeta?.model_used ?? "";
  const displayLocal = finalAnswer?.is_local_only ?? streamMeta?.is_local_only ?? false;

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      {/* LEFT / MAIN STAGE: Grounded Question & Streaming Answer */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {/* Scrollable Answer Area */}
        <div className="themed-scroll min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8">
          <div className="mx-auto max-w-3xl space-y-5">
            {!activeQuestion ? (
              <div className="pt-8">
                <EmptyState
                  icon={MessageSquareText}
                  title="Ask your Second Brain"
                  description="Every factual sentence is grounded exclusively in your indexed notes with clickable [1] chunk citations. Out-of-vault questions are refused honestly instead of hallucinated."
                />
              </div>
            ) : (
              <>
                {/* Question Banner */}
                <div className="rounded-lg border border-border bg-surface/60 px-4 py-3">
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.09em] text-muted-foreground">
                    Question
                  </div>
                  <div className="mt-1 text-base font-semibold text-foreground">
                    {activeQuestion}
                  </div>
                </div>

                {/* Error Alert (Mid-stream boundary or local-only fail-closed) */}
                {streamError && (
                  <Alert variant="destructive">
                    <ShieldAlert className="h-4 w-4" />
                    <AlertTitle className="text-xs font-semibold">
                      {streamError.code === "stream_interrupted"
                        ? "Stream Interrupted Mid-Response (Provider Switch Blocked)"
                        : streamError.code === "local_private_unavailable"
                          ? "Local Private Mode — Ollama Unavailable"
                          : "LLM Request Failed"}
                    </AlertTitle>
                    <AlertDescription className="mt-1 space-y-2 text-xs">
                      <p>{streamError.detail}</p>
                      {streamError.code === "stream_interrupted" && (
                        <p className="text-muted-foreground">
                          To avoid mixing two models mid-answer, fallback was halted after the
                          first token. You can retry cleanly below.
                        </p>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => void runAsk(activeQuestion)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry Question
                        </Button>
                        {streamError.code === "local_private_unavailable" && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => openSettingsModal()}
                          >
                            Open Privacy &amp; LLM Settings
                          </Button>
                        )}
                      </div>
                    </AlertDescription>
                  </Alert>
                )}

                {/* Answer Card */}
                {(displayAnswer || asking) && (
                  <div className="rounded-lg border border-border bg-card">
                    {/* Provenance Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/40 px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {finalAnswer ? (
                          finalAnswer.refused ? (
                            <Badge variant="warning" className="gap-1">
                              <AlertTriangle className="h-3 w-3" />
                              Refused (Low Evidence)
                            </Badge>
                          ) : (
                            <Badge variant="success" className="gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Grounded · {finalAnswer.cited_indices.length} cited
                            </Badge>
                          )
                        ) : (
                          <Badge variant="info" className="gap-1">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Streaming…
                          </Badge>
                        )}

                        {displayProvider && (
                          <ProviderBadge
                            provider={displayProvider}
                            model={displayModel}
                            isLocalOnly={displayLocal}
                          />
                        )}
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                        {streamMeta && streamMeta.retrieval_latency_ms > 0 && (
                          <span>retrieval {streamMeta.retrieval_latency_ms.toFixed(0)} ms</span>
                        )}
                        {finalAnswer && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {finalAnswer.latency_ms.toFixed(0)} ms
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Markdown Body with Clickable [N] Citations */}
                    <div className="p-5">
                      {displayAnswer ? (
                        <PlatformMarkdown
                          content={displayAnswer}
                          citations={citations}
                          activeCitationIndex={selectedCitationIdx}
                          onCitationClick={(idx) => {
                            setSelectedCitationIdx(idx);
                            setRightTab("evidence");
                          }}
                        />
                      ) : (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          Retrieving active chunks and waiting for first token…
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Bottom Docked Question Composer */}
        <form
          onSubmit={handleSubmit}
          className="shrink-0 border-t border-border bg-surface/40 px-5 py-3.5 md:px-8"
        >
          <div className="mx-auto max-w-3xl space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {scopedNote && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-primary/35 bg-primary-soft px-2 py-1 text-xs font-medium text-primary">
                    <FileText className="h-3 w-3 shrink-0" />
                    <span className="max-w-[200px] truncate">
                      Scoped to: {scopedNote.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setScopedNote(null);
                        router.replace("/ask");
                      }}
                      title="Clear note scope (search whole vault)"
                      className="rounded p-0.5 hover:bg-primary/15"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                )}

                <Select value={topK} onValueChange={setTopK}>
                  <SelectTrigger className="h-7.5 w-28 bg-background text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="4">Top 4 chunks</SelectItem>
                    <SelectItem value="6">Top 6 chunks</SelectItem>
                    <SelectItem value="10">Top 10 chunks</SelectItem>
                  </SelectContent>
                </Select>

                {!scopedNote && (
                  <Select value={tag} onValueChange={setTag}>
                    <SelectTrigger className="h-7.5 w-36 bg-background text-xs">
                      <SelectValue placeholder="All tags" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All vault tags</SelectItem>
                      {tags.map((t) => (
                        <SelectItem key={t.tag} value={t.tag}>
                          #{t.tag} ({t.count})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Switch
                  id="stream-toggle"
                  checked={useStreaming}
                  onCheckedChange={setUseStreaming}
                />
                <Label htmlFor="stream-toggle" className="text-xs text-muted-foreground">
                  Stream SSE
                </Label>
              </div>
            </div>

            <div className="flex gap-2">
              <Textarea
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void runAsk(question);
                  }
                }}
                placeholder="Ask a question grounded in your notes… (Enter to ask, Shift+Enter for newline)"
                className="min-h-[52px] flex-1 resize-none bg-background text-sm"
              />
              {asking ? (
                <Button
                  type="button"
                  variant="destructive"
                  className="h-auto px-4"
                  onClick={handleStop}
                >
                  <Square className="h-4 w-4" />
                  Stop
                </Button>
              ) : (
                <Button
                  type="submit"
                  className="h-auto px-4"
                  disabled={!question.trim()}
                >
                  <Send className="h-4 w-4" />
                  Ask
                </Button>
              )}
            </div>
          </div>
        </form>
      </div>

      {/* RIGHT PANE: Citation Evidence & Q&A History */}
      <aside className="hidden w-[348px] shrink-0 flex-col border-l border-border bg-surface/35 lg:flex">
        <Tabs
          value={rightTab}
          onValueChange={(v) => setRightTab(v as "evidence" | "history")}
          className="flex h-full min-h-0 flex-col"
        >
          <div className="border-b border-border px-3 py-2">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="evidence" className="gap-1.5 text-xs">
                <BookOpen className="h-3.5 w-3.5" />
                Evidence ({citations.length})
              </TabsTrigger>
              <TabsTrigger value="history" className="gap-1.5 text-xs">
                <History className="h-3.5 w-3.5" />
                History ({history.length})
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent
            value="evidence"
            className="themed-scroll mt-0 min-h-0 flex-1 overflow-y-auto p-3"
          >
            {citations.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Retrieved source chunks and similarity scores will appear here when you ask a
                question.
              </div>
            ) : (
              <div className="space-y-2.5">
                {citations.map((cite) => {
                  const isSelected = selectedCitationIdx === cite.index;
                  const pct = Math.max(0, Math.min(100, Math.round(cite.score * 100)));
                  const noteHref = `/?note=${encodeURIComponent(cite.note_id)}&chunk=${cite.chunk_index}`;
                  return (
                    <div
                      key={cite.chunk_id}
                      ref={(el) => {
                        evidenceCardRefs.current[cite.index] = el;
                      }}
                      onClick={() => setSelectedCitationIdx(cite.index)}
                      className={cn(
                        "cursor-pointer rounded-lg border p-3 text-xs transition-colors",
                        isSelected
                          ? "border-primary bg-primary-soft/50 ring-1 ring-primary/30"
                          : "border-border bg-background hover:border-border-strong"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded bg-primary text-[10.5px] font-mono font-semibold text-primary-foreground">
                            {cite.index}
                          </span>
                          <span className="truncate font-semibold text-foreground">
                            {cite.title}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10.5px] text-primary">
                          {pct}%
                        </span>
                      </div>

                      <div className="mt-1 truncate font-mono text-[10.5px] text-muted-foreground">
                        {cite.relative_path}
                        {cite.heading_path ? ` · ${cite.heading_path}` : ""}
                        {cite.page_number !== null ? ` · p.${cite.page_number}` : ""}
                      </div>

                      <p className="mt-2 line-clamp-4 text-[11.5px] leading-relaxed text-muted-foreground">
                        {cite.snippet}
                      </p>

                      <div className="mt-2.5 flex justify-end">
                        <Link
                          href={noteHref}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-primary hover:underline"
                        >
                          Open source chunk
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent
            value="history"
            className="themed-scroll mt-0 min-h-0 flex-1 overflow-y-auto p-3"
          >
            {history.length > 0 && (
              <div className="mb-2 flex justify-end">
                <ConfirmAction
                  title="Clear all Q&A history?"
                  description="This permanently deletes all saved questions and answers from local SQLite storage."
                  confirmLabel="Clear History"
                  onConfirm={handleClearHistory}
                  trigger={
                    <Button size="xs" variant="outline" className="text-destructive">
                      <Trash2 className="h-3 w-3" />
                      Clear All
                    </Button>
                  }
                />
              </div>
            )}

            {history.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Saved Q&amp;A history will appear here.
              </div>
            ) : (
              <div className="space-y-2">
                {history.map((item) => (
                  <div
                    key={item.question_id ?? item.created_at}
                    className="group rounded-lg border border-border bg-background p-2.5 text-xs transition-colors hover:border-primary/40"
                  >
                    <button
                      type="button"
                      onClick={() => loadFromHistory(item)}
                      className="w-full text-left"
                    >
                      <div className="line-clamp-2 font-medium text-foreground">
                        {item.question}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-1 font-mono text-[10px] text-muted-foreground">
                        <span>
                          {item.provider_used} ·{" "}
                          {item.refused ? "refused" : `${item.citations.length} cites`}
                        </span>
                        <span>{item.latency_ms.toFixed(0)} ms</span>
                      </div>
                    </button>
                    {item.question_id && (
                      <div className="mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleDeleteHistory(item.question_id!)}
                          className="text-[10.5px] text-muted-foreground opacity-70 hover:text-destructive hover:opacity-100"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </aside>
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8">
          <Skeleton className="h-8 w-64" />
        </div>
      }
    >
      <AskRagInner />
    </Suspense>
  );
}
