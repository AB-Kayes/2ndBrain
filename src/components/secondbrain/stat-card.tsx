"use client";

import type { LucideIcon } from "lucide-react";
import { useCountUp } from "@/hooks/use-count-up";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: number | null | undefined;
  sublabel?: string;
  icon: LucideIcon;
  format?: (val: number) => string;
  tone?: "default" | "warning" | "success";
  className?: string;
}

export function StatCard({
  label,
  value,
  sublabel,
  icon: Icon,
  format,
  tone = "default",
  className,
}: StatCardProps) {
  const animated = useCountUp(typeof value === "number" ? value : 0, 450);
  const display =
    typeof value === "number"
      ? format
        ? format(animated)
        : animated.toLocaleString()
      : "—";

  return (
    <div className={cn("p-4", className)}>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <Icon
          className={cn(
            "h-3.5 w-3.5",
            tone === "warning"
              ? "text-warning"
              : tone === "success"
                ? "text-success"
                : "text-primary"
          )}
        />
      </div>
      <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-foreground">
        {display}
      </div>
      {sublabel && (
        <div className="mt-1 truncate text-xs text-muted-foreground">{sublabel}</div>
      )}
    </div>
  );
}
