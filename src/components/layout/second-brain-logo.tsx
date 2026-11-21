"use client";

import { BrainCircuit } from "lucide-react";
import { cn } from "@/lib/utils";

interface SecondBrainLogoProps {
  compact?: boolean;
  className?: string;
}

export function SecondBrainLogo({ compact = false, className }: SecondBrainLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
        <BrainCircuit className="h-5 w-5" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-tight text-foreground">
            Second Brain
          </span>
          <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Local RAG KB
          </span>
        </span>
      )}
    </span>
  );
}
