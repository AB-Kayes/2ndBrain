"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Cloud,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Radio,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Sliders,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, SectionLabel } from "@/components/secondbrain/primitives";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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

export default function SettingsPage() {
  const [settings, setSettings] = useState<PublicSettingsPayload | null>(null);
  const [modelsData, setModelsData] = useState<ModelsRegistryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Write-only API secrets form state (never pre-populated from server!)
  const [groqKeyInput, setGroqKeyInput] = useState("");
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [savingSecrets, setSavingSecrets] = useState(false);

  // Live probe & LLM test state
  const [probing, setProbing] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [testResult, setTestResult] = useState<TestLLMResponse | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  // Reconciliation report
  const [reconciling, setReconciling] = useState(false);
  const [reconcileReport, setReconcileReport] = useState<ReconcileReport | null>(null);

  const loadAll = useCallback(async (probeLive = false) => {
    try {
      const [s, m] = await Promise.all([
        getSettings(),
        getModels({ include_experimental: true, probe_live: probeLive }),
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
    void loadAll(false);
  }, [loadAll]);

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
      toast.success("Runtime settings saved to data/settings.json.");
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
      toast.success(`${label} atomically updated in .env (write-only).`);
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
      toast.success(
        `Live probe complete. Ollama: ${m.ollama_reachable ? "reachable" : "offline"}.`
      );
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

  if (loading || !settings) {
    return (
      <div className="space-y-4 p-8">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const groqModels = (modelsData?.models ?? []).filter(
    (m) =>
      m.provider === "groq" &&
      (settings.allow_experimental_models || m.tier === "production")
  );
  const geminiModels = (modelsData?.models ?? []).filter((m) => m.provider === "gemini");

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Privacy, LLM Registry & Secret Isolation"
        title="Settings"
        description="Configure backend-enforced privacy policy, model capability routing, write-only .env API keys, and local RAG thresholds."
        icon={Settings}
        actions={
          <Button
            size="sm"
            disabled={savingSettings}
            onClick={() => void handleSaveSettings()}
          >
            {savingSettings ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save Settings
          </Button>
        }
      />

      <div className="mx-auto w-full max-w-5xl space-y-8 px-5 py-6 md:px-7">
        {/* 1. Privacy Policy */}
        <section>
          <SectionLabel>Backend-Enforced Privacy Policy</SectionLabel>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                {
                  mode: "local_only" as PrivacyMode,
                  icon: Lock,
                  title: "Local Only (Ollama Fail-Closed)",
                  desc: "Strictly routes all LLM calls to local Ollama. If Ollama is unreachable, requests fail closed (HTTP 503) and NEVER fall back to Groq or Gemini.",
                },
                {
                  mode: "cloud_allowed" as PrivacyMode,
                  icon: Cloud,
                  title: "Cloud Allowed (Groq / Gemini Fallback)",
                  desc: "Embeddings & ChromaDB stay 100% local, while RAG synthesis uses your configured Groq/Gemini fallback chain and tags every answer with actual provider_used.",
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
                    "flex items-start gap-3 rounded-lg border p-4 text-left transition-colors",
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
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <span>{opt.title}</span>
                      {selected && (
                        <Badge variant="default" className="text-[10px]">
                          Active
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {opt.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. LLM Routing & Model Registry */}
        <section className="space-y-4">
          <SectionLabel
            action={
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  disabled={probing}
                  onClick={handleProbeLive}
                >
                  <Radio className={`h-3.5 w-3.5 ${probing ? "animate-pulse" : ""}`} />
                  Probe Live Models
                </Button>
                <Button
                  size="xs"
                  variant="default"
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
            }
          >
            LLM Provider Chain &amp; Model Capabilities
          </SectionLabel>

          {testResult && (
            <Alert>
              <CheckCircle2 className="h-4 w-4 text-success" />
              <AlertTitle className="text-xs font-semibold">
                Connected: {testResult.provider_used} · {testResult.model_used} (
                {testResult.latency_ms.toFixed(0)} ms)
              </AlertTitle>
              <AlertDescription className="text-xs text-muted-foreground">
                Reply preview: <code>{testResult.reply_preview}</code> · Local only:{" "}
                {String(testResult.is_local_only)}
              </AlertDescription>
            </Alert>
          )}

          {testError && (
            <Alert variant="destructive">
              <AlertTitle className="text-xs font-semibold">LLM Connection Test Failed</AlertTitle>
              <AlertDescription className="text-xs">{testError}</AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
            <div>
              <Label className="text-xs">Primary Provider (Cloud Allowed Mode)</Label>
              <Select
                value={settings.primary_llm_provider}
                onValueChange={(v) =>
                  setSettings({ ...settings, primary_llm_provider: v as ProviderName })
                }
              >
                <SelectTrigger className="mt-1 h-8.5 text-xs">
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
                <SelectTrigger className="mt-1 h-8.5 text-xs">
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
                <SelectTrigger className="mt-1 h-8.5 font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {groqModels.map((m) => (
                    <SelectItem key={m.model_id} value={m.model_id} className="font-mono text-xs">
                      {m.model_id} ({m.tier})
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
                <SelectTrigger className="mt-1 h-8.5 font-mono text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {geminiModels.map((m) => (
                    <SelectItem key={m.model_id} value={m.model_id} className="font-mono text-xs">
                      {m.model_id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="ollama-url" className="text-xs">
                Local Ollama Base URL
              </Label>
              <Input
                id="ollama-url"
                value={settings.ollama_base_url}
                onChange={(e) => setSettings({ ...settings, ollama_base_url: e.target.value })}
                className="mt-1 h-8.5 font-mono text-xs"
              />
            </div>

            <div>
              <Label htmlFor="ollama-model" className="text-xs">
                Local Ollama Model
              </Label>
              <Input
                id="ollama-model"
                value={settings.ollama_model}
                onChange={(e) => setSettings({ ...settings, ollama_model: e.target.value })}
                className="mt-1 h-8.5 font-mono text-xs"
              />
            </div>

            <div className="flex items-center justify-between rounded-md border border-border bg-surface/50 px-3 py-2 sm:col-span-2">
              <div>
                <div className="text-xs font-medium text-foreground">
                  Allow Experimental Models (Opt-In)
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Unlocks <code>qwen/qwen3.8-27b</code> in the Groq selector without ever
                  auto-enrolling it in production fallback chains.
                </div>
              </div>
              <Switch
                checked={settings.allow_experimental_models}
                onCheckedChange={(checked) =>
                  setSettings({ ...settings, allow_experimental_models: checked })
                }
              />
            </div>
          </div>

          {/* Capability Matrix Table */}
          {modelsData && (
            <div className="overflow-hidden rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead>Capabilities</TableHead>
                    <TableHead className="text-right">Max Out</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {modelsData.models.map((spec) => (
                    <TableRow key={`${spec.provider}:${spec.model_id}`}>
                      <TableCell className="font-mono text-xs font-medium">
                        {spec.model_id}
                      </TableCell>
                      <TableCell className="text-xs capitalize">{spec.provider}</TableCell>
                      <TableCell>
                        <Badge
                          variant={spec.tier === "production" ? "success" : "warning"}
                          className="text-[10px]"
                        >
                          {spec.tier}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {spec.is_local && (
                            <Badge variant="success" className="text-[10px]">
                              Local
                            </Badge>
                          )}
                          {spec.supports_streaming && (
                            <Badge variant="outline" className="text-[10px]">
                              Stream
                            </Badge>
                          )}
                          {spec.supports_temperature ? (
                            <Badge variant="outline" className="text-[10px]">
                              Temp
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[10px]">
                              No Temp (3.x)
                            </Badge>
                          )}
                          {spec.supports_reasoning_effort && (
                            <Badge variant="outline" className="text-[10px]">
                              Reasoning
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {spec.max_output_tokens}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        {/* 3. Write-Only .env API Secrets */}
        <section className="space-y-3">
          <SectionLabel>Write-Only API Secrets (.env Isolated)</SectionLabel>
          <div className="space-y-4 rounded-lg border border-border bg-card p-4">
            <div className="flex items-start gap-2.5 rounded-md border border-border bg-surface/60 p-3 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <span>
                API keys are written atomically to your gitignored <code>.env</code> with
                user-only file permissions, never persisted in <code>data/settings.json</code>,
                and never returned by <code>GET /api/v1/settings</code>.
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="groq-key" className="flex items-center gap-1.5 text-xs">
                    <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                    GROQ_API_KEY
                  </Label>
                  <Badge
                    variant={settings.groq_api_key_configured ? "success" : "outline"}
                    className="text-[10px]"
                  >
                    {settings.groq_api_key_configured ? "Configured in .env" : "Not Set"}
                  </Badge>
                </div>
                <div className="flex gap-1.5">
                  <Input
                    id="groq-key"
                    type="password"
                    autoComplete="off"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder="Enter new gsk_... key (write-only)"
                    className="h-8.5 font-mono text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={savingSecrets || !groqKeyInput.trim()}
                    onClick={() =>
                      void handleSaveSecrets({ groq_api_key: groqKeyInput.trim() }, "GROQ_API_KEY")
                    }
                  >
                    Save
                  </Button>
                  {settings.groq_api_key_configured && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={savingSecrets}
                      onClick={() => void handleSaveSecrets({ groq_api_key: "" }, "GROQ_API_KEY")}
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="gemini-key" className="flex items-center gap-1.5 text-xs">
                    <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                    GEMINI_API_KEY
                  </Label>
                  <Badge
                    variant={settings.gemini_api_key_configured ? "success" : "outline"}
                    className="text-[10px]"
                  >
                    {settings.gemini_api_key_configured ? "Configured in .env" : "Not Set"}
                  </Badge>
                </div>
                <div className="flex gap-1.5">
                  <Input
                    id="gemini-key"
                    type="password"
                    autoComplete="off"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder="Enter new Gemini API key (write-only)"
                    className="h-8.5 font-mono text-xs"
                  />
                  <Button
                    size="sm"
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
                      size="sm"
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
          </div>
        </section>

        {/* 4. Retrieval Thresholds, Chunking & Index Reconciliation */}
        <section className="space-y-3">
          <SectionLabel>Retrieval Thresholds &amp; Vault Maintenance</SectionLabel>
          <div className="grid gap-5 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  <Sliders className="h-3.5 w-3.5 text-primary" />
                  RAG Grounding Refusal Threshold
                </span>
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
              <p className="text-[11px] text-muted-foreground">
                Queries below this top cosine similarity are refused deterministically without
                invoking any LLM (NFR-04).
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">Connection Similarity Threshold</span>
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
              <p className="text-[11px] text-muted-foreground">
                Minimum centroid cosine similarity for suggesting hidden cross-note connections.
              </p>
            </div>

            <div>
              <Label htmlFor="chunk-size" className="text-xs">
                Chunk Size (characters)
              </Label>
              <Input
                id="chunk-size"
                type="number"
                min={200}
                max={4000}
                value={settings.chunk_size_chars}
                onChange={(e) =>
                  setSettings({ ...settings, chunk_size_chars: Number(e.target.value) || 900 })
                }
                className="mt-1 h-8.5 font-mono text-xs"
              />
            </div>

            <div>
              <Label htmlFor="chunk-overlap" className="text-xs">
                Chunk Overlap (characters)
              </Label>
              <Input
                id="chunk-overlap"
                type="number"
                min={0}
                max={1000}
                value={settings.chunk_overlap_chars}
                onChange={(e) =>
                  setSettings({ ...settings, chunk_overlap_chars: Number(e.target.value) || 150 })
                }
                className="mt-1 h-8.5 font-mono text-xs"
              />
            </div>

            <div className="flex flex-col justify-between gap-3 border-t border-border pt-4 sm:col-span-2 sm:flex-row sm:items-center">
              <div className="text-xs">
                <div className="font-medium text-foreground">
                  Filesystem &amp; Versioned Vector Reconciliation
                </div>
                <div className="text-muted-foreground">
                  Registers orphaned vault files, recovers incomplete indexing rows, and purges
                  stale ChromaDB vectors.
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={reconciling}
                onClick={handleReconcile}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${reconciling ? "animate-spin" : ""}`} />
                Run Reconciliation
              </Button>
            </div>

            {reconcileReport && (
              <div className="flex flex-wrap gap-2 rounded-md border border-border bg-surface p-3 font-mono text-[11px] sm:col-span-2">
                <span>orphans_registered: {reconcileReport.registered_orphan_files}</span>
                <span>· reindexed: {reconcileReport.reindexed_notes}</span>
                <span>· purged_chunks: {reconcileReport.purged_orphan_chunks}</span>
                <span>· purged_centroids: {reconcileReport.purged_orphan_centroids}</span>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
