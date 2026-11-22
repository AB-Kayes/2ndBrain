"use client";

import { Cloud, Cpu, Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { IndexStatus, PrivacyMode, SyncStatus } from "@/lib/api";

export function IndexStatusBadge({ status }: { status: IndexStatus }) {
  if (status === "indexed") {
    return <Badge variant="success">Indexed</Badge>;
  }
  if (status === "failed") {
    return <Badge variant="destructive">Index Failed</Badge>;
  }
  if (status === "indexing") {
    return <Badge variant="info">Indexing…</Badge>;
  }
  return <Badge variant="warning">{status}</Badge>;
}

export function SyncStatusBadge({ status }: { status: SyncStatus }) {
  switch (status) {
    case "synced":
      return <Badge variant="success">Synced</Badge>;
    case "local_modified":
      return <Badge variant="info">Local Edited</Badge>;
    case "conflict":
      return <Badge variant="warning">Conflict</Badge>;
    case "source_missing":
      return <Badge variant="destructive">Source Missing</Badge>;
    default:
      return <Badge variant="outline">Managed</Badge>;
  }
}

export function FileTypeBadge({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center rounded border border-border bg-surface-inset px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-muted-foreground">
      {type}
    </span>
  );
}

export function PrivacyBadge({ mode }: { mode: PrivacyMode }) {
  if (mode === "local_only") {
    return (
      <Badge variant="success" className="gap-1">
        <Lock className="h-3 w-3" />
        Local Private
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <Cloud className="h-3 w-3" />
      Cloud Allowed
    </Badge>
  );
}

export function ProviderBadge({
  provider,
  model,
  isLocalOnly,
}: {
  provider: string;
  model: string;
  isLocalOnly: boolean;
}) {
  if (provider === "none") {
    return (
      <Badge variant="warning" className="gap-1 font-mono text-[10.5px]">
        Grounding Gate (No LLM)
      </Badge>
    );
  }
  return (
    <Badge
      variant={isLocalOnly ? "success" : "secondary"}
      className="gap-1.5 font-mono text-[10.5px] font-medium"
    >
      {isLocalOnly ? <Lock className="h-3 w-3" /> : <Cpu className="h-3 w-3" />}
      <span>
        {provider} · {model}
      </span>
    </Badge>
  );
}
