"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "next-themes";
import {
  Activity,
  ChevronLeft,
  Cloud,
  FileText,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  Lock,
  Menu,
  MessageSquareText,
  Moon,
  Network,
  Search,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";
import { SecondBrainLogo } from "@/components/layout/second-brain-logo";
import { CommandPalette } from "@/components/secondbrain/command-palette";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getBackendHealth, type HealthPayload } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV_GROUPS = [
  {
    group: "Workspace",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/notes", label: "Vault & Notes", icon: FileText },
      { href: "/ask", label: "Ask AI (RAG)", icon: MessageSquareText },
      { href: "/search", label: "Search Compare", icon: Search },
    ],
  },
  {
    group: "Discovery",
    items: [
      { href: "/connections", label: "Connections", icon: GitBranch },
      { href: "/insights", label: "Insights", icon: Sparkles },
      { href: "/graph", label: "Knowledge Graph", icon: Network },
    ],
  },
  {
    group: "System",
    items: [
      { href: "/evaluation", label: "Evaluation Lab", icon: FlaskConical },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const MOBILE_NAV = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/notes", label: "Notes", icon: FileText },
  { href: "/ask", label: "Ask", icon: MessageSquareText },
  { href: "/search", label: "Search", icon: Search },
];

const ROUTE_TITLES: Record<string, string> = {
  "/": "Dashboard",
  "/notes": "Vault & Notes",
  "/ask": "Ask AI (RAG)",
  "/search": "Search Compare",
  "/connections": "Connections",
  "/insights": "Insights",
  "/graph": "Knowledge Graph",
  "/evaluation": "Evaluation Lab",
  "/settings": "Settings",
};

// Persistent sidebar scroll memory across client navigations (preserved from nexus-management).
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
    getBackendHealth()
      .then((data) => {
        if (active) {
          setHealth(data);
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHealthError(err instanceof Error ? err.message : "Backend offline");
        }
      });
    return () => {
      active = false;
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
          const targetTop = Math.max(0, activeEl.offsetTop - 120);
          container.scrollTop = targetTop;
          persistentSidebarScrollTop = targetTop;
        }
      }
    }
  }, [activeHref]);

  const pageLabel = ROUTE_TITLES[pathname] ?? "Workspace";
  const isLocalOnly = health?.privacy_mode === "local_only";

  return (
    <div className="h-screen w-full overflow-hidden bg-background text-foreground">
      <div className="flex h-screen md:p-3">
        <div className="relative flex h-full w-full overflow-hidden bg-card md:rounded-2xl md:border md:border-border md:shadow-[var(--shadow-card)]">
          {/* Desktop Left Rail */}
          <aside
            className={cn(
              "hidden h-full shrink-0 flex-col border-r border-border bg-sidebar transition-[width] duration-200 md:flex",
              collapsed ? "w-[72px]" : "w-[248px]"
            )}
          >
            <div
              className={cn(
                "flex h-16 shrink-0 items-center px-4",
                collapsed && "justify-center px-2"
              )}
            >
              <Link href="/" aria-label="AI Second Brain" className="flex items-center">
                <SecondBrainLogo compact={collapsed} />
              </Link>
            </div>

            <nav
              ref={desktopNavRef}
              onScroll={(e) => {
                persistentSidebarScrollTop = e.currentTarget.scrollTop;
              }}
              className="themed-scroll min-h-0 flex-1 overflow-y-auto px-2 py-2"
            >
              <TooltipProvider delayDuration={100}>
                {NAV_GROUPS.map((group) => (
                  <div key={group.group} className="mb-5">
                    {!collapsed && (
                      <div className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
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
                              "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13.5px] font-medium transition-colors",
                              active
                                ? "bg-primary text-primary-foreground shadow-sm"
                                : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-foreground",
                              collapsed && "justify-center px-0"
                            )}
                          >
                            <span
                              className={cn(
                                "grid h-6 w-6 place-items-center rounded-md",
                                active
                                  ? "bg-white/15 text-primary-foreground"
                                  : "text-foreground/70 group-hover:text-foreground"
                              )}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            {!collapsed && <span className="truncate">{item.label}</span>}
                          </Link>
                        );

                        return (
                          <li key={item.href}>
                            {collapsed ? (
                              <Tooltip>
                                <TooltipTrigger asChild>{linkNode}</TooltipTrigger>
                                <TooltipContent side="right" className="font-medium">
                                  {item.label}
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

            <div className="shrink-0 border-t border-sidebar-border p-2">
              <button
                type="button"
                onClick={() => setCollapsed((v) => !v)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                  collapsed && "justify-center"
                )}
              >
                <ChevronLeft
                  className={cn("h-4 w-4 transition-transform", collapsed && "rotate-180")}
                />
                {!collapsed && <span>Collapse</span>}
              </button>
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
                  className="fixed inset-0 z-40 bg-foreground/40 backdrop-blur-sm md:hidden"
                  onClick={() => setMobileOpen(false)}
                />
                <motion.aside
                  initial={{ x: -280 }}
                  animate={{ x: 0 }}
                  exit={{ x: -280 }}
                  transition={{ type: "spring", damping: 26, stiffness: 240 }}
                  className="fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col border-r border-border bg-sidebar md:hidden"
                >
                  <div className="flex h-16 items-center px-4">
                    <Link href="/" onClick={() => setMobileOpen(false)}>
                      <SecondBrainLogo />
                    </Link>
                  </div>
                  <nav
                    className="flex-1 overflow-y-auto px-2 py-2"
                    onClick={() => setMobileOpen(false)}
                  >
                    {NAV_GROUPS.map((group) => (
                      <div key={group.group} className="mb-5">
                        <div className="mb-1.5 px-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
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
                                    "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm",
                                    active
                                      ? "bg-primary text-primary-foreground"
                                      : "text-sidebar-foreground/85"
                                  )}
                                >
                                  <Icon className="h-4 w-4" />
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

          {/* Right Workspace */}
          <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
            <header className="z-20 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur-md md:px-6">
              <button
                type="button"
                className="md:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                <Link
                  href="/"
                  className="hidden text-muted-foreground transition-colors hover:text-foreground md:inline"
                >
                  Home
                </Link>
                {pathname !== "/" && (
                  <>
                    <span className="hidden text-muted-foreground/50 md:inline">›</span>
                    <span className="truncate font-medium text-foreground">{pageLabel}</span>
                  </>
                )}
              </div>

              <CommandPalette />

              {/* Privacy Policy Pill */}
              <Badge
                variant={isLocalOnly ? "success" : "outline"}
                className="hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium sm:inline-flex"
              >
                {isLocalOnly ? (
                  <>
                    <Lock className="h-3 w-3" />
                    Local Private
                  </>
                ) : (
                  <>
                    <Cloud className="h-3 w-3" />
                    Cloud Allowed
                  </>
                )}
              </Badge>

              {/* Backend Health Popover */}
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Backend status"
                    className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Activity
                      className={cn(
                        "h-4 w-4",
                        health?.status === "ok"
                          ? "text-success"
                          : healthError
                            ? "text-destructive"
                            : "text-muted-foreground"
                      )}
                    />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-72 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Backend Service</span>
                    <Badge variant={health?.status === "ok" ? "success" : "destructive"}>
                      {health?.status === "ok" ? "Online" : "Offline"}
                    </Badge>
                  </div>
                  <div className="mt-3 space-y-1.5 text-muted-foreground">
                    <div className="flex justify-between">
                      <span>FastAPI Port</span>
                      <span className="font-mono text-foreground">
                        :{health?.backend_port ?? 8001}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Privacy Mode</span>
                      <span className="font-mono text-foreground">
                        {health?.privacy_mode ?? "unknown"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Environment</span>
                      <span className="font-mono text-foreground">
                        {health?.environment ?? (healthError ? "unreachable" : "loading")}
                      </span>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>

              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                aria-label="Toggle theme"
              >
                {mounted && resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            </header>

            <main
              ref={mainRef}
              id="app-main"
              className="themed-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-20 md:pb-0"
            >
              {children}
            </main>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-border bg-card/95 backdrop-blur-md md:hidden">
        {MOBILE_NAV.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-w-[44px] flex-col items-center gap-0.5 px-3 py-2 text-[10px]",
                active ? "text-primary" : "text-muted-foreground"
              )}
            >
              <Icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
