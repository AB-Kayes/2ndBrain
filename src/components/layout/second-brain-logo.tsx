"use client";

import { cn } from "@/lib/utils";

interface SecondBrainLogoProps {
  compact?: boolean;
  className?: string;
}

export function SecondBrainLogo({ compact = false, className }: SecondBrainLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2 select-none", className)}>
      <span className="relative grid h-7 w-7 shrink-0 place-items-center rounded-md border border-primary/25 bg-primary-soft text-primary">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="h-4 w-4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="6.5" cy="7.5" r="2.2" />
          <circle cx="17.5" cy="6.5" r="2.2" />
          <circle cx="12" cy="17.5" r="2.2" />
          <circle cx="12" cy="11.5" r="1.6" fill="currentColor" stroke="none" />
          <path d="M8.4 8.6L10.7 10.4" />
          <path d="M15.7 7.8L13.3 10.3" />
          <path d="M12 13.1V15.3" />
          <path d="M7.6 9.5L10.8 15.6" strokeOpacity="0.45" />
          <path d="M16.5 8.5L13.2 15.6" strokeOpacity="0.45" />
        </svg>
      </span>
      {!compact && (
        <span className="flex items-baseline gap-1.5 leading-none">
          <span className="text-[14px] font-semibold tracking-tight text-foreground">
            Second Brain
          </span>
          <span className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-muted-foreground">
            PKM
          </span>
        </span>
      )}
    </span>
  );
}
