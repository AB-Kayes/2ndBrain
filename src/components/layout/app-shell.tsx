"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import {
  Cloud,
  Database,
  FileText,
  FlaskConical,
  GitBranch,
  Keyboard,
  LayoutDashboard,
  Lock,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { SecondBrainLogo } from "@/components/layout/second-brain-logo";
import { CommandPalette } from "@/components/secondbrain/command-palette";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  getBackendHealth,
  getSystemStats,
  type HealthPayload,
  type SystemStatsPayload,
} from "@/lib/api";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  shortcut: string;
}

const NAV_GROUPS: { group: string; items: NavItem[] }[] = [
  {
    group: "Vault",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard, shortcut: "G D" },
      { href: "/notes", label: "Notes", icon: FileText, shortcut: "G N" },
      { href: "/search", label: "Search Compare", icon: Search, shortcut: "G S" },
      { href: "/ask", label: "Ask AI", icon: MessageSquareText, shortcut: "G A" },
    ],
  },
  {
    group: "Discovery",
    items: [
      { href: "/connections", label: "Connections", icon: GitBranch, shortcut: "G C" },
      { href: "/insights", label: "Insights", icon: Sparkles, shortcut: "G I" },
      { href: "/graph", label: "Graph View", icon: Network, shortcut: "G G" },
    ],
  },
  {
    group: "System",
    items: [
      { href: "/evaluation", label: "Evaluation Lab", icon: FlaskConical, shortcut: "G E" },
      { href: "/settings", label: "Settings", icon: Settings, shortcut: "G ," },
    ],
  },
];

const MOBILE_NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/notes", label: "Notes", icon: FileText },
  { href: "/ask", label: "Ask", icon: MessageSquareText },
  { href: "/search", label: "Search", icon: Search },
];

const ROUTE_META: Record<string, { title: string; section: string; icon: LucideIcon }> = {
  "/": { title: "Overview", section: "Vault", icon: LayoutDashboard },
  "/notes": { title: "Notes", section: "Vault", icon: FileText },
  "/search": { title: "Search Compare", section: "Vault", icon: Search },
  "/ask": { title: "Ask AI", section: "Vault", icon: MessageSquareText },
  "/connections": { title: "Connections", section: "Discovery", icon: GitBranch },
  "/insights": { title: "Insights", section: "Discovery", icon: Sparkles },
  "/graph": { title: "Graph View", section: "Discovery", icon: Network },
  "/evaluation": { title: "Evaluation Lab", section: "System", icon: FlaskConical },
  "/settings": { title: "Settings", section: "System", icon: Settings },
};

let persistentSidebarScrollTop = 0;
let lastActiveSidebarHref: string | null = null;

function normalizePath(path: string): string {
  if (!path || path === "/") return "/";
  return path.endsWith("/") ? path.slice(0, -1) : path;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = normalizePath(usePathname() || "/");
  const [collapsed, setCollapsedState] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [stats, setStats] = useState<SystemStatsPayload | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const { resolvedTheme, setTheme } = useTheme();
  const mainRef = useRef<HTMLElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMounted(true);
    const saved = localStorage.getItem("secondbrain_sidebar_collapsed");
    if (saved === "true") setCollapsedState(true);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      Promise.all([getBackendHealth(), getSystemStats().catch(() => null)])
        .then(([healthData, statsData]) => {
          if (!active) return;
          setHealth(healthData);
          setStats(statsData);
          setHealthError(null);
        })
        .catch((err: unknown) => {
          if (active) {
            setHealthError(err instanceof Error ? err.message : "Backend offline");
          }
        });
    };
    refresh();
    window.addEventListener("secondbrain:vault-updated", refresh);
    return () => {
      active = false;
      window.removeEventListener("secondbrain:vault-updated", refresh);
    };
  }, [pathname]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname]);

  const setCollapsed = (next: boolean | ((prev: boolean) => boolean)) => {
    setCollapsedState((prev) => {
      const value = typeof next === "function" ? next(prev) : next;
      if (typeof window !== "undefined") {
        localStorage.setItem("secondbrain_sidebar_collapsed", String(value));
      }
      return value;
    });
  };

  const isRouteActive = (href: string): boolean => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const activeHref = NAV_GROUPS.flatMap((g) => g.items).find((i) =>
    isRouteActive(i.href)
  )?.href;

  useLayoutEffect(() => {
    const container = desktopNavRef.current;
    if (!container || !activeHref) return;

    container.scrollTop = persistentSidebarScrollTop;
    if (lastActiveSidebarHref !== activeHref) {
      lastActiveSidebarHref = activeHref;
      if (activeHref === "/") {
        container.scrollTop = 0;
        persistentSidebarScrollTop = 0;
        return;
      }
      const activeEl = container.querySelector<HTMLElement>('[data-active="true"]');
      if (activeEl) {
        const containerRect = container.getBoundingClientRect();
        const activeRect = activeEl.getBoundingClientRect();
        if (activeRect.top < containerRect.top || activeRect.bottom > containerRect.bottom) {
          const targetTop = Math.max(0, activeEl.offsetTop - 96);
          container.scrollTop = targetTop;
          persistentSidebarScrollTop = targetTop;
        }
      }
    }
  }, [activeHref]);

  const activeMeta = ROUTE_META[pathname] ?? {
    title: "Workspace",
    section: "Vault",
    icon: LayoutDashboard,
  };
  const ActiveIcon = activeMeta.icon;
  const isLocalOnly = health?.privacy_mode === "local_only";
  const isOnline = health?.status === "ok";

  const openShortcuts = () => {
    window.dispatchEvent(new Event("secondbrain:open-shortcuts"));
  };
  const openPalette = () => {
    window.dispatchEvent(new Event("secondbrain:open-palette"));
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground">
      {/* Desktop Edge-to-Edge PKM Sidebar */}
      <aside
        className={cn(
          "hidden h-full shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-150 md:flex",
          collapsed ? "w-[56px]" : "w-[232px]"
        )}
      >
        {/* Top Brand & Collapse Bar */}
        <div
          className={cn(
            "flex h-11 shrink-0 items-center border-b border-sidebar-border px-3",
            collapsed ? "justify-center px-1" : "justify-between"
          )}
        >
          <Link href="/" aria-label="AI Second Brain" className="flex min-w-0 items-center">
            <SecondBrainLogo compact={collapsed} />
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Quick Switcher Trigger inside Sidebar */}
        <div className={cn("shrink-0 px-2.5 pt-2.5 pb-1", collapsed && "flex justify-center px-1")}>
          <CommandPalette triggerVariant={collapsed ? "icon" : "sidebar"} />
        </div>

        {/* Navigation Groups */}
        <nav
          ref={desktopNavRef}
          onScroll={(e) => {
            persistentSidebarScrollTop = e.currentTarget.scrollTop;
          }}
          className="themed-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2"
        >
          <TooltipProvider delayDuration={120}>
            {NAV_GROUPS.map((group, groupIdx) => (
              <div
                key={group.group}
                className={cn(
                  groupIdx > 0 && "mt-4",
                  collapsed && groupIdx > 0 && "border-t border-sidebar-border pt-3"
                )}
              >
                {!collapsed && (
                  <div className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-[0.09em] text-muted-foreground/85">
                    {group.group}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isRouteActive(item.href);
                    const Icon = item.icon;
                    const linkNode = (
                      <Link
                        href={item.href}
                        data-active={active ? "true" : undefined}
                        className={cn(
                          "group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors",
                          active
                            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                          collapsed && "justify-center px-0"
                        )}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-primary"
                          />
                        )}
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors",
                            active
                              ? "text-primary"
                              : "text-muted-foreground group-hover:text-foreground"
                          )}
                        />
                        {!collapsed && (
                          <>
                            <span className="flex-1 truncate">{item.label}</span>
                            <span className="font-mono text-[10px] text-muted-foreground/0 transition-opacity group-hover:text-muted-foreground/70">
                              {item.shortcut}
                            </span>
                          </>
                        )}
                      </Link>
                    );

                    return (
                      <li key={item.href}>
                        {collapsed ? (
                          <Tooltip>
                            <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                            <TooltipContent side="right" className="flex items-center gap-2 text-xs">
                              <span>{item.label}</span>
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {item.shortcut}
                              </span>
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          linkNode
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </TooltipProvider>
        </nav>

        {/* Sidebar Bottom Controls */}
        <div
          className={cn(
            "shrink-0 border-t border-sidebar-border p-2",
            collapsed ? "flex flex-col items-center gap-1" : "flex items-center justify-between gap-1"
          )}
        >
          {collapsed ? (
            <>
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
                title="Toggle theme"
                className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                {mounted && resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={openShortcuts}
                className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Shortcuts</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
                title="Toggle light/dark theme"
                className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
              >
                {mounted && resolvedTheme === "dark" ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[1px] md:hidden"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: -264 }}
              animate={{ x: 0 }}
              exit={{ x: -264 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-sidebar-border bg-sidebar md:hidden"
            >
              <div className="flex h-11 items-center justify-between border-b border-sidebar-border px-3">
                <Link href="/" onClick={() => setMobileOpen(false)}>
                  <SecondBrainLogo />
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation"
                  className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav
                className="flex-1 overflow-y-auto px-2 py-3"
                onClick={() => setMobileOpen(false)}
              >
                {NAV_GROUPS.map((group, idx) => (
                  <div key={group.group} className={cn(idx > 0 && "mt-4")}>
                    <div className="mb-1 px-2 text-[10.5px] font-medium uppercase tracking-[0.09em] text-muted-foreground">
                      {group.group}
                    </div>
                    <ul className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = isRouteActive(item.href);
                        return (
                          <li key={item.href}>
                            <Link
                              href={item.href}
                              className={cn(
                                "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm",
                                active
                                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                                  : "text-sidebar-foreground/80"
                              )}
                            >
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-y-1.5 left-0 w-[2.5px] rounded-full bg-primary"
                                />
                              )}
                              <Icon
                                className={cn(
                                  "h-4 w-4",
                                  active ? "text-primary" : "text-muted-foreground"
                                )}
                              />
                              {item.label}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Full-Bleed Main Workspace Pane */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {/* Slim Workspace Top Strip (Obsidian-style tab/header bar) */}
        <header className="z-20 flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3.5 md:px-5">
          <div className="flex min-w-0 items-center gap-2 text-[13px]">
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <span className="hidden text-muted-foreground md:inline">
              {activeMeta.section}
            </span>
            <span className="hidden text-muted-foreground/45 md:inline">/</span>
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <ActiveIcon className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="truncate">{activeMeta.title}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile quick jump trigger */}
            <button
              type="button"
              onClick={openPalette}
              aria-label="Quick switcher"
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
            >
              <Search className="h-4 w-4" />
            </button>

            {/* Privacy Indicator */}
            <Link
              href="/settings"
              className={cn(
                "hidden items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors sm:inline-flex",
                isLocalOnly
                  ? "border-success/30 bg-success/10 text-success hover:bg-success/15"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground"
              )}
            >
              {isLocalOnly ? (
                <>
                  <Lock className="h-3 w-3" />
                  <span>Local Private</span>
                </>
              ) : (
                <>
                  <Cloud className="h-3 w-3" />
                  <span>Cloud Allowed</span>
                </>
              )}
            </Link>

            {/* Vault & Backend Status Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Vault engine status"
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isOnline
                        ? "bg-success"
                        : healthError
                          ? "bg-destructive"
                          : "bg-muted-foreground"
                    )}
                  />
                  <span className="hidden font-mono sm:inline">
                    {isOnline ? `:${health?.backend_port ?? 8001}` : healthError ? "Offline" : "…"}
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 p-3.5 text-xs">
                <div className="flex items-center justify-between border-b border-border pb-2.5">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Database className="h-3.5 w-3.5 text-primary" />
                    Local Vault Engine
                  </span>
                  <Badge variant={isOnline ? "success" : "destructive"}>
                    {isOnline ? "Connected" : "Offline"}
                  </Badge>
                </div>
                <div className="mt-2.5 space-y-1.5 text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Indexed Notes</span>
                    <span className="font-mono text-foreground">
                      {stats ? `${stats.indexed_notes} / ${stats.total_notes}` : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Vector Chunks</span>
                    <span className="font-mono text-foreground">
                      {stats ? stats.vector_chunk_count : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Embeddings</span>
                    <span className="font-mono text-foreground">
                      {stats ? `${stats.embedding_dimensions}d local` : "local"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>FastAPI Port</span>
                    <span className="font-mono text-foreground">
                      :{health?.backend_port ?? 8001}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Privacy Policy</span>
                    <span className="font-mono text-foreground">
                      {health?.privacy_mode ?? "unknown"}
                    </span>
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {/* Mobile Theme Toggle */}
            <button
              type="button"
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground md:hidden"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Content Region */}
        <main
          ref={mainRef}
          id="app-main"
          className="themed-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-16 md:pb-0"
        >
          {children}
        </main>

        {/* Desktop Obsidian-Style Bottom Status Strip */}
        <footer className="hidden h-7 shrink-0 items-center justify-between border-t border-border bg-sidebar px-3.5 text-[11px] text-muted-foreground md:flex">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  isOnline ? "bg-success" : "bg-destructive"
                )}
              />
              <span>{isOnline ? "Engine ready" : "Backend unreachable"}</span>
            </span>
            <span className="text-border-strong">|</span>
            <span className="font-mono">
              {stats ? `${stats.total_notes} notes · ${stats.total_chunks} chunks` : "Vault loading…"}
            </span>
            {stats && stats.conflict_notes > 0 && (
              <>
                <span className="text-border-strong">|</span>
                <span className="font-mono text-warning">
                  {stats.conflict_notes} sync conflict{stats.conflict_notes > 1 ? "s" : ""}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 font-mono">
            <span>{stats?.embedding_model.split("/").pop() ?? "all-MiniLM-L6-v2"}</span>
            <span className="text-border-strong">|</span>
            <span>{isLocalOnly ? "local_only" : "cloud_allowed"}</span>
            <span className="text-border-strong">|</span>
            <button
              type="button"
              onClick={openShortcuts}
              className="transition-colors hover:text-foreground"
            >
              ? help
            </button>
          </div>
        </footer>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-border bg-background/95 backdrop-blur-sm md:hidden">
        {MOBILE_NAV.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-w-[44px] flex-col items-center gap-0.5 px-3 py-1.5 text-[10px]",
                active ? "font-medium text-primary" : "text-muted-foreground"
              )}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
