import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRelativeDate(value?: string | number | Date | null): string {
  if (!value) return "—";
  const normalized =
    typeof value === "string" && !value.includes("T") && !value.includes("Z")
      ? value.replace(" ", "T")
      : value;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return String(value);

  const deltaSeconds = Math.floor((Date.now() - parsed.getTime()) / 1000);
  if (deltaSeconds >= 0 && deltaSeconds < 60) return "Just now";
  const deltaMinutes = Math.floor(deltaSeconds / 60);
  if (deltaMinutes > 0 && deltaMinutes < 60) return `${deltaMinutes}m ago`;
  const deltaHours = Math.floor(deltaMinutes / 60);
  if (deltaHours > 0 && deltaHours < 24) return `${deltaHours}h ago`;
  const deltaDays = Math.floor(deltaHours / 24);
  if (deltaDays > 0 && deltaDays < 7) return `${deltaDays}d ago`;

  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: parsed.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}

export function formatByteSize(bytes?: number | null): string {
  if (!bytes || Number.isNaN(bytes) || bytes <= 0) return "—";
  const kb = bytes / 1024;
  if (kb < 1) return "< 1 KB";
  if (kb < 1024) return `${Math.round(kb * 10) / 10} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}
