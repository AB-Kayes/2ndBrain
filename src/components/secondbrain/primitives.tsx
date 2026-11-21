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
        "flex flex-col gap-4 px-4 pt-4 pb-4 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] md:px-8 md:pt-5 md:pb-5",
        alignClass
      )}
    >
      <div className="flex min-w-0 flex-col gap-3">
        {backHref && (
          <Link
            href={backHref}
            className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {backLabel || "Back"}
          </Link>
        )}
        <div className="flex min-w-0 items-start gap-4">
          {Icon && (
            <div className="hidden h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm sm:grid">
              <Icon className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            {eyebrow && (
              <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                {eyebrow}
              </div>
            )}
            <h1 className="text-2xl font-semibold leading-tight tracking-tight sm:truncate">
              {title}
            </h1>
            {description && (
              <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col items-start gap-2 sm:shrink-0 sm:items-end">
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {meta && <div className="text-[11px] text-muted-foreground">{meta}</div>}
      </div>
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
      <h2 className="text-sm font-semibold tracking-tight text-foreground">{children}</h2>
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
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface-inset px-6 py-14 text-center">
      <div className="mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-ink text-ink-foreground">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
