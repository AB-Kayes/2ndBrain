"use client";

import { useEffect, useState } from "react";
import { BrainCircuit, CheckCircle2, FileText, GitBranch, MessageSquareText, Search } from "lucide-react";
import { PageHeader } from "@/components/secondbrain/primitives";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getBackendHealth, type HealthPayload } from "@/lib/api";

export default function DashboardPage() {
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getBackendHealth()
      .then(setHealth)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Failed to reach backend")
      );
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Phase 0 Foundation"
        title="AI Second Brain"
        description="Unified local-first workspace shell with FastAPI proxy integration and Warm Ivory / Violet Noir theming."
        icon={BrainCircuit}
      />

      <div className="space-y-6 px-4 pb-10 md:px-8">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Backend Gateway</CardDescription>
              <CardTitle className="flex items-center justify-between text-lg">
                <span>FastAPI :{health?.backend_port ?? 8001}</span>
                <Badge variant={health?.status === "ok" ? "success" : "destructive"}>
                  {health?.status === "ok" ? "Connected" : error ? "Offline" : "Checking"}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {error ? error : "Proxied cleanly from Next.js /health endpoint."}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Privacy Policy</CardDescription>
              <CardTitle className="text-lg">
                {health?.privacy_mode === "local_only" ? "Local Only (Ollama)" : "Cloud Allowed"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Embeddings and ChromaDB remain local in all modes.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Environment</CardDescription>
              <CardTitle className="text-lg capitalize">
                {health?.environment ?? "development"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Localhost Host/Origin + CSRF middleware active.
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Active Milestone</CardDescription>
              <CardTitle className="flex items-center gap-2 text-lg">
                <CheckCircle2 className="h-4 w-4 text-success" />
                Phase 0 Ready
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Next up: Phase 1 indexing, Obsidian sync, and search.
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Workspace Roadmap Preview</CardTitle>
            <CardDescription>
              Left navigation rail mirrors AutoPings with Obsidian-style split views on each workspace route.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: FileText, title: "Vault & Notes", desc: "3-pane Obsidian explorer, viewer & Markdown editor (Phase 1 & 3)" },
              { icon: Search, title: "Search Compare", desc: "Side-by-side Chroma semantic vs. SQLite FTS5 keyword (Phase 1 & 3)" },
              { icon: MessageSquareText, title: "Ask AI (RAG)", desc: "Streaming citations and strict groundedness refusal (Phase 2 & 3)" },
              { icon: GitBranch, title: "Discovery & Eval", desc: "AI connections, insights, 2D graph & Section 5 metrics (Phases 4–5)" },
            ].map((item) => (
              <div key={item.title} className="surface-card p-4">
                <item.icon className="mb-2 h-4 w-4 text-primary" />
                <div className="text-sm font-semibold">{item.title}</div>
                <p className="mt-1 text-xs text-muted-foreground">{item.desc}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
