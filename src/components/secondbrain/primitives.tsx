"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  backHref?: string;
  backLabel?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  icon?: LucideIcon;
  meta?: ReactNode;
  alignActions?: "start" | "center" | "end";
  bordered?: boolean;
}

export function PageHeader({
  backHref,
  backLabel,
  eyebrow,
  title,
  description,
  actions,
  icon: Icon,
  meta,
  alignActions = "end",
  bordered = true,
}: PageHeaderProps) {
  const alignClass =
    alignActions === "start"
      ? "sm:items-start"
      : alignActions === "center"
        ? "sm:items-center"
        : "sm:items-end";

  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-5 py-5 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] md:px-7",
        bordered && "border-b border-border/80 bg-surface/40",
        alignClass
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        {backHref && (
          <Link
            href={backHref}
            className="mb-0.5 inline-flex w-fit items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel || "Back"}
          </Link>
        )}

        {eyebrow && (
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            {Icon && <Icon className="h-3.5 w-3.5" />}
            <span>{eyebrow}</span>
          </div>
        )}

        <div className="flex min-w-0 items-center gap-2.5">
          {!eyebrow && Icon && (
            <Icon className="h-5 w-5 shrink-0 text-primary" />
          )}
          <h1 className="text-xl font-semibold leading-tight tracking-tight sm:truncate md:text-2xl">
            {title}
          </h1>
        </div>

        {description && (
          <p className="max-w-2xl text-[13.5px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>

      {(actions || meta) && (
        <div className="flex flex-col items-start gap-1.5 sm:shrink-0 sm:items-end">
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
          {meta && <div className="font-mono text-[11px] text-muted-foreground">{meta}</div>}
        </div>
      )}
    </div>
  );
}

export function SectionLabel({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {children}
      </h2>
      {action}
    </div>
  );
}

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon: Icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-surface/60 px-6 py-12 text-center">
      <div className="mb-3 grid h-10 w-10 place-items-center rounded-md border border-border bg-background text-muted-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
