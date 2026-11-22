"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Radio,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  getModels,
  getSettings,
  reconcileIndex,
  testLlmConnection,
  updateSecrets,
  updateSettings,
  type ModelsRegistryResponse,
  type PrivacyMode,
  type ProviderName,
  type PublicSettingsPayload,
  type ReconcileReport,
  type TestLLMResponse,
} from "@/lib/api";
import { cn } from "@/lib/utils";

export function openSettingsModal(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("secondbrain:open-settings"));
  }
}

export function SettingsDialog() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<PublicSettingsPayload | null>(null);
  const [modelsData, setModelsData] = useState<ModelsRegistryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Write-only secret inputs (never pre-populated from server)
  const [groqKeyInput, setGroqKeyInput] = useState("");
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [savingSecrets, setSavingSecrets] = useState(false);

  // Live probe & LLM test
  const [probing, setProbing] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testResult, setTestResult] = useState<TestLLMResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // Reconciliation
  const [reconciling, setReconciling] = useState(false);
  const [reconcileReport, setReconcileReport] = useState<ReconcileReport | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, m] = await Promise.all([
        getSettings(),
        getModels({ include_experimental: true, probe_live: false }),
      ]);
      setSettings(s);
      setModelsData(m);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "," && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("secondbrain:open-settings", onOpen);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("secondbrain:open-settings", onOpen);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (open) {
      void loadAll();
    }
  }, [open, loadAll]);

  const handleSaveSettings = async (patch?: Partial<PublicSettingsPayload>) => {
    if (!settings) return;
    setSavingSettings(true);
    try {
      const next = patch ? { ...settings, ...patch } : settings;
      const updated = await updateSettings({
        privacy_mode: next.privacy_mode,
        allow_experimental_models: next.allow_experimental_models,
        primary_llm_provider: next.primary_llm_provider,
        fallback_llm_provider: next.fallback_llm_provider,
        groq_model: next.groq_model,
        gemini_model: next.gemini_model,
        ollama_base_url: next.ollama_base_url,
        ollama_model: next.ollama_model,
        chunk_size_chars: next.chunk_size_chars,
        chunk_overlap_chars: next.chunk_overlap_chars,
        min_rag_similarity: next.min_rag_similarity,
        connection_similarity_threshold: next.connection_similarity_threshold,
      });
      setSettings(updated);
      toast.success("Settings saved.");
      const m = await getModels({ include_experimental: true });
      setModelsData(m);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSecrets = async (
    payload: { groq_api_key?: string | null; gemini_api_key?: string | null },
    label: string
  ) => {
    setSavingSecrets(true);
    try {
      const res = await updateSecrets(payload);
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              groq_api_key_configured: res.groq_api_key_configured,
              gemini_api_key_configured: res.gemini_api_key_configured,
            }
          : prev
      );
      if (payload.groq_api_key !== undefined) setGroqKeyInput("");
      if (payload.gemini_api_key !== undefined) setGeminiKeyInput("");
      toast.success(`${label} updated atomically in .env (write-only).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update secret");
    } finally {
      setSavingSecrets(false);
    }
  };

  const handleProbeLive = async () => {
    setProbing(true);
    try {
      const m = await getModels({ include_experimental: true, probe_live: true });
      setModelsData(m);
      toast.success(`Live probe complete. Ollama: ${m.ollama_reachable ? "reachable" : "offline"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Probe failed");
    } finally {
      setProbing(false);
    }
  };

  const handleTestLlm = async () => {
    setTestingLlm(true);
    setTestResult(null);
    setTestError(null);
    try {
      const res = await testLlmConnection();
      setTestResult(res);
      toast.success(`Connected to ${res.provider_used} (${res.model_used}) in ${res.latency_ms} ms.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "LLM test failed";
      setTestError(msg);
      toast.error(msg);
    } finally {
      setTestingLlm(false);
    }
  };

  const handleReconcile = async () => {
    setReconciling(true);
    try {
      const rep = await reconcileIndex();
      setReconcileReport(rep);
      toast.success("Vault & vector index reconciliation complete.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reconciliation failed");
    } finally {
      setReconciling(false);
    }
  };

  const groqModels = (modelsData?.models ?? []).filter(
    (m) =>
      m.provider === "groq" &&
      ((settings?.allow_experimental_models ?? false) || m.tier === "production")
  );
  const geminiModels = (modelsData?.models ?? []).filter((m) => m.provider === "gemini");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border px-6 py-4">
          <div className="flex items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="text-base">Settings</DialogTitle>
              <DialogDescription className="text-xs">
                Privacy policy, LLM routing, and write-only <code>.env</code> secrets (⌘,).
              </DialogDescription>
            </div>
            <Button
              size="sm"
              disabled={savingSettings || !settings}
              onClick={() => void handleSaveSettings()}
            >
              {savingSettings ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save
            </Button>
          </div>
        </DialogHeader>

        <div className="themed-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {loading || !settings ? (
            <div className="space-y-3">
              <Skeleton className="h-20 w-full" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <>
              {/* 1. Privacy Policy */}
              <section className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Privacy Policy (Backend-Enforced)
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        mode: "local_only" as PrivacyMode,
                        icon: Lock,
                        title: "Local Only (Ollama Fail-Closed)",
                        desc: "Strictly local Ollama. Fails closed (503) if unreachable; never calls Groq/Gemini.",
                      },
                      {
                        mode: "cloud_allowed" as PrivacyMode,
                        icon: Cloud,
                        title: "Cloud Allowed (Groq / Gemini)",
                        desc: "Local embeddings & ChromaDB; cloud LLM synthesis with actual provider provenance.",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = settings.privacy_mode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => void handleSaveSettings({ privacy_mode: opt.mode })}
                        className={cn(
                          "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
                          selected
                            ? "border-primary bg-primary-soft/50 ring-1 ring-primary/30"
                            : "border-border bg-card hover:border-border-strong"
                        )}
                      >
                        <opt.icon
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0",
                            selected ? "text-primary" : "text-muted-foreground"
                          )}
                        />
                        <div>
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <span>{opt.title}</span>
                            {selected && (
                              <Badge variant="default" className="text-[9.5px]">
                                Active
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {opt.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. LLM Provider & Model Routing */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    LLM Provider &amp; Models
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={testingLlm}
                    onClick={handleTestLlm}
                  >
                    {testingLlm ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Cpu className="h-3.5 w-3.5" />
                    )}
                    Test Active LLM
                  </Button>
                </div>

                {testResult && (
                  <Alert>
                    <CheckCircle2 className="h-4 w-4 text-success" />
                    <AlertTitle className="text-xs font-semibold">
                      Connected: {testResult.provider_used} · {testResult.model_used} (
                      {testResult.latency_ms.toFixed(0)} ms)
                    </AlertTitle>
                    <AlertDescription className="text-xs text-muted-foreground">
                      Reply: <code>{testResult.reply_preview}</code>
                    </AlertDescription>
                  </Alert>
                )}

                {testError && (
                  <Alert variant="destructive">
                    <AlertTitle className="text-xs font-semibold">Connection Failed</AlertTitle>
                    <AlertDescription className="text-xs">{testError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid gap-3 rounded-lg border border-border bg-surface/40 p-3.5 sm:grid-cols-2">
                  <div>
                    <Label className="text-xs">Primary Provider</Label>
                    <Select
                      value={settings.primary_llm_provider}
                      onValueChange={(v) =>
                        setSettings({ ...settings, primary_llm_provider: v as ProviderName })
                      }
                    >
                      <SelectTrigger className="mt-1 h-8 bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="groq">Groq</SelectItem>
                        <SelectItem value="gemini">Gemini Developer API</SelectItem>
                        <SelectItem value="ollama">Ollama (Local)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs">Fallback Provider</Label>
                    <Select
                      value={settings.fallback_llm_provider}
                      onValueChange={(v) =>
                        setSettings({ ...settings, fallback_llm_provider: v as ProviderName })
                      }
                    >
                      <SelectTrigger className="mt-1 h-8 bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="gemini">Gemini Developer API</SelectItem>
                        <SelectItem value="groq">Groq</SelectItem>
                        <SelectItem value="ollama">Ollama (Local)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs">Groq Model</Label>
                    <Select
                      value={settings.groq_model}
                      onValueChange={(v) => setSettings({ ...settings, groq_model: v })}
                    >
                      <SelectTrigger className="mt-1 h-8 bg-background font-mono text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {groqModels.map((m) => (
                          <SelectItem
                            key={m.model_id}
                            value={m.model_id}
                            className="font-mono text-xs"
                          >
                            {m.model_id}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-xs">Gemini Model</Label>
                    <Select
                      value={settings.gemini_model}
                      onValueChange={(v) => setSettings({ ...settings, gemini_model: v })}
                    >
                      <SelectTrigger className="mt-1 h-8 bg-background font-mono text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {geminiModels.map((m) => (
                          <SelectItem
                            key={m.model_id}
                            value={m.model_id}
                            className="font-mono text-xs"
                          >
                            {m.model_id}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="dlg-ollama-url" className="text-xs">
                      Ollama Base URL
                    </Label>
                    <Input
                      id="dlg-ollama-url"
                      value={settings.ollama_base_url}
                      onChange={(e) =>
                        setSettings({ ...settings, ollama_base_url: e.target.value })
                      }
                      className="mt-1 h-8 bg-background font-mono text-xs"
                    />
                  </div>

                  <div>
                    <Label htmlFor="dlg-ollama-model" className="text-xs">
                      Ollama Local Model
                    </Label>
                    <Input
                      id="dlg-ollama-model"
                      value={settings.ollama_model}
                      onChange={(e) => setSettings({ ...settings, ollama_model: e.target.value })}
                      className="mt-1 h-8 bg-background font-mono text-xs"
                    />
                  </div>
                </div>
              </section>

              {/* 3. Write-Only .env API Secrets */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-success" />
                  Write-Only API Keys (.env Isolated)
                </div>

                <div className="grid gap-3 rounded-lg border border-border bg-surface/40 p-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="dlg-groq-key" className="flex items-center gap-1 text-xs">
                        <KeyRound className="h-3 w-3 text-muted-foreground" />
                        GROQ_API_KEY
                      </Label>
                      <Badge
                        variant={settings.groq_api_key_configured ? "success" : "outline"}
                        className="text-[10px]"
                      >
                        {settings.groq_api_key_configured ? "Configured" : "Not Set"}
                      </Badge>
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        id="dlg-groq-key"
                        type="password"
                        autoComplete="off"
                        value={groqKeyInput}
                        onChange={(e) => setGroqKeyInput(e.target.value)}
                        placeholder="gsk_… (write-only)"
                        className="h-8 bg-background font-mono text-xs"
                      />
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={savingSecrets || !groqKeyInput.trim()}
                        onClick={() =>
                          void handleSaveSecrets(
                            { groq_api_key: groqKeyInput.trim() },
                            "GROQ_API_KEY"
                          )
                        }
                      >
                        Save
                      </Button>
                      {settings.groq_api_key_configured && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-destructive"
                          disabled={savingSecrets}
                          onClick={() =>
                            void handleSaveSecrets({ groq_api_key: "" }, "GROQ_API_KEY")
                          }
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="dlg-gemini-key" className="flex items-center gap-1 text-xs">
                        <KeyRound className="h-3 w-3 text-muted-foreground" />
                        GEMINI_API_KEY
                      </Label>
                      <Badge
                        variant={settings.gemini_api_key_configured ? "success" : "outline"}
                        className="text-[10px]"
                      >
                        {settings.gemini_api_key_configured ? "Configured" : "Not Set"}
                      </Badge>
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        id="dlg-gemini-key"
                        type="password"
                        autoComplete="off"
                        value={geminiKeyInput}
                        onChange={(e) => setGeminiKeyInput(e.target.value)}
                        placeholder="Gemini key (write-only)"
                        className="h-8 bg-background font-mono text-xs"
                      />
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={savingSecrets || !geminiKeyInput.trim()}
                        onClick={() =>
                          void handleSaveSecrets(
                            { gemini_api_key: geminiKeyInput.trim() },
                            "GEMINI_API_KEY"
                          )
                        }
                      >
                        Save
                      </Button>
                      {settings.gemini_api_key_configured && (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-destructive"
                          disabled={savingSecrets}
                          onClick={() =>
                            void handleSaveSecrets({ gemini_api_key: "" }, "GEMINI_API_KEY")
                          }
                        >
                          Clear
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </section>

              {/* 4. Collapsible Advanced & Maintenance Disclosure */}
              <section className="rounded-lg border border-border">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <span className="flex items-center gap-1.5">
                    <Sliders className="h-3.5 w-3.5" />
                    Advanced Thresholds, Capability Matrix &amp; Index Reconciliation
                  </span>
                  {advancedOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>

                {advancedOpen && (
                  <div className="space-y-4 border-t border-border p-4 text-xs">
                    {/* Sliders & Chunking */}
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <div className="flex justify-between">
                          <span>RAG Grounding Refusal Threshold</span>
                          <span className="font-mono font-semibold text-primary">
                            {settings.min_rag_similarity.toFixed(2)}
                          </span>
                        </div>
                        <Slider
                          min={0.05}
                          max={0.85}
                          step={0.05}
                          value={[settings.min_rag_similarity]}
                          onValueChange={([v]) =>
                            setSettings({ ...settings, min_rag_similarity: Number(v.toFixed(2)) })
                          }
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between">
                          <span>Connection Threshold</span>
                          <span className="font-mono font-semibold text-primary">
                            {settings.connection_similarity_threshold.toFixed(2)}
                          </span>
                        </div>
                        <Slider
                          min={0.2}
                          max={0.85}
                          step={0.02}
                          value={[settings.connection_similarity_threshold]}
                          onValueChange={([v]) =>
                            setSettings({
                              ...settings,
                              connection_similarity_threshold: Number(v.toFixed(2)),
                            })
                          }
                        />
                      </div>

                      <div>
                        <Label htmlFor="dlg-chunk-size" className="text-xs">
                          Chunk Size (chars)
                        </Label>
                        <Input
                          id="dlg-chunk-size"
                          type="number"
                          min={200}
                          max={4000}
                          value={settings.chunk_size_chars}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              chunk_size_chars: Number(e.target.value) || 900,
                            })
                          }
                          className="mt-1 h-8 font-mono text-xs"
                        />
                      </div>

                      <div>
                        <Label htmlFor="dlg-chunk-overlap" className="text-xs">
                          Chunk Overlap (chars)
                        </Label>
                        <Input
                          id="dlg-chunk-overlap"
                          type="number"
                          min={0}
                          max={1000}
                          value={settings.chunk_overlap_chars}
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              chunk_overlap_chars: Number(e.target.value) || 150,
                            })
                          }
                          className="mt-1 h-8 font-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Experimental Toggle + Live Probe */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface/40 px-3 py-2">
                      <label className="flex cursor-pointer items-center gap-2">
                        <Switch
                          checked={settings.allow_experimental_models}
                          onCheckedChange={(checked) =>
                            setSettings({ ...settings, allow_experimental_models: checked })
                          }
                        />
                        <span>Allow experimental models (e.g. qwen/qwen3.8-27b)</span>
                      </label>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={probing}
                        onClick={handleProbeLive}
                      >
                        <Radio className={`h-3 w-3 ${probing ? "animate-pulse" : ""}`} />
                        Probe Live Models
                      </Button>
                    </div>

                    {/* Compact Capability Table */}
                    {modelsData && (
                      <div className="overflow-hidden rounded-md border border-border">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Model</TableHead>
                              <TableHead>Tier</TableHead>
                              <TableHead>Capabilities</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {modelsData.models.map((spec) => (
                              <TableRow key={`${spec.provider}:${spec.model_id}`}>
                                <TableCell className="font-mono text-[11px]">
                                  {spec.model_id}
                                </TableCell>
                                <TableCell>
                                  <Badge
                                    variant={spec.tier === "production" ? "success" : "warning"}
                                    className="text-[9.5px]"
                                  >
                                    {spec.tier}
                                  </Badge>
                                </TableCell>
                                <TableCell>
                                  <div className="flex flex-wrap gap-1">
                                    {spec.is_local && (
                                      <Badge variant="success" className="text-[9.5px]">
                                        Local
                                      </Badge>
                                    )}
                                    {spec.supports_temperature ? (
                                      <Badge variant="outline" className="text-[9.5px]">
                                        Temp
                                      </Badge>
                                    ) : (
                                      <Badge variant="secondary" className="text-[9.5px]">
                                        No Temp (3.x)
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}

                    {/* Index Reconciliation */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <span className="text-muted-foreground">
                        Recover orphan files &amp; purge stale ChromaDB chunks.
                      </span>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={reconciling}
                        onClick={handleReconcile}
                      >
                        <RefreshCw className={`h-3 w-3 ${reconciling ? "animate-spin" : ""}`} />
                        Run Reconciliation
                      </Button>
                    </div>

                    {reconcileReport && (
                      <div className="rounded border border-border bg-surface p-2 font-mono text-[10.5px] text-muted-foreground">
                        orphans: {reconcileReport.registered_orphan_files} · reindexed:{" "}
                        {reconcileReport.reindexed_notes} · purged_chunks:{" "}
                        {reconcileReport.purged_orphan_chunks} · purged_centroids:{" "}
                        {reconcileReport.purged_orphan_centroids}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
