"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner";
import { CheckCircle2, Info, AlertTriangle, XCircle, Loader2 } from "lucide-react"

const Toaster = ({
  ...props
}) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme}
      className="toaster group font-sans"
      position="top-right"
      icons={{
        success: (
          <CheckCircle2 className="h-4 w-4 text-success shrink-0" />
        ),
        info: (
          <Info className="h-4 w-4 text-primary shrink-0" />
        ),
        warning: (
          <AlertTriangle className="h-4 w-4 text-warning shrink-0" />
        ),
        error: (
          <XCircle className="h-4 w-4 text-destructive shrink-0" />
        ),
        loading: (
          <Loader2 className="h-4 w-4 text-primary animate-spin shrink-0" />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--success-bg": "var(--popover)",
          "--success-text": "var(--popover-foreground)",
          "--success-border": "var(--border)",
          "--error-bg": "var(--popover)",
          "--error-text": "var(--popover-foreground)",
          "--error-border": "var(--border)",
          "--border-radius": "var(--radius)",
        }
      }
      toastOptions={{
        classNames: {
          toast: "group toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-xl group-[.toaster]:p-4 font-sans text-xs border transition-colors",
          title: "font-semibold text-xs tracking-tight text-foreground",
          description: "text-[11.5px] text-muted-foreground mt-0.5 leading-snug",
          actionButton: "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground text-xs font-medium rounded-lg px-2.5 py-1 transition-colors hover:bg-primary/90",
          cancelButton: "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground text-xs font-medium rounded-lg px-2.5 py-1 transition-colors hover:bg-muted/80",
          success: "group-[.toaster]:border-success/30 !bg-popover !text-foreground",
          error: "group-[.toaster]:border-destructive/30 !bg-popover !text-foreground",
          info: "group-[.toaster]:border-border !bg-popover !text-foreground",
          warning: "group-[.toaster]:border-warning/30 !bg-popover !text-foreground",
        },
      }}
      {...props} />
  );
}

export { Toaster }
