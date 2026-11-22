"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  FileText,
  FlaskConical,
  GitBranch,
  Keyboard,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Search,
  Settings,
  Sparkles,
  SunMoon,
  type LucideIcon,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const SHORTCUTS = [
  { keys: ["⌘", "K"], label: "Open quick switcher", group: "General" },
  { keys: ["?"], label: "Show keyboard shortcuts", group: "General" },
  { keys: ["Esc"], label: "Close modal or palette", group: "General" },
  { keys: ["G", "D"], label: "Go to Dashboard", group: "Navigation" },
  { keys: ["G", "N"], label: "Go to Vault & Notes", group: "Navigation" },
  { keys: ["G", "A"], label: "Go to Ask AI (RAG)", group: "Navigation" },
  { keys: ["G", "S"], label: "Go to Search Compare", group: "Navigation" },
  { keys: ["G", "C"], label: "Go to Connections", group: "Navigation" },
  { keys: ["G", "I"], label: "Go to Insights", group: "Navigation" },
  { keys: ["G", "G"], label: "Go to 2D Graph", group: "Navigation" },
  { keys: ["G", "E"], label: "Go to Evaluation Lab", group: "Navigation" },
  { keys: ["G", ","], label: "Go to Settings", group: "Navigation" },
];

const GOTO_ROUTES: Record<string, string> = {
  d: "/",
  n: "/notes",
  a: "/ask",
  s: "/search",
  c: "/connections",
  i: "/insights",
  g: "/graph",
  e: "/evaluation",
  ",": "/settings",
};

function isTypingElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable
  );
}

interface PaletteCommand {
  id: string;
  label: string;
  group: "Workspace" | "Discovery" | "System" | "Actions";
  icon: LucideIcon;
  href?: string;
  keywords?: string;
  hint?: string;
  action?: () => void;
}

interface CommandPaletteProps {
  triggerVariant?: "sidebar" | "icon" | "hidden";
  className?: string;
}

export function CommandPalette({
  triggerVariant = "sidebar",
  className,
}: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  const commands = useMemo<PaletteCommand[]>(
    () => [
      { id: "dash", label: "Dashboard", group: "Workspace", icon: LayoutDashboard, href: "/", hint: "G D" },
      { id: "notes", label: "Vault & Notes", group: "Workspace", icon: FileText, href: "/notes", keywords: "obsidian markdown editor", hint: "G N" },
      { id: "ask", label: "Ask AI (RAG)", group: "Workspace", icon: MessageSquareText, href: "/ask", keywords: "chat citations llama", hint: "G A" },
      { id: "search", label: "Search Compare", group: "Workspace", icon: Search, href: "/search", keywords: "semantic keyword fts5", hint: "G S" },
      { id: "connections", label: "Connections", group: "Discovery", icon: GitBranch, href: "/connections", keywords: "related notes links", hint: "G C" },
      { id: "insights", label: "Insights", group: "Discovery", icon: Sparkles, href: "/insights", keywords: "clusters summaries", hint: "G I" },
      { id: "graph", label: "Knowledge Graph", group: "Discovery", icon: Network, href: "/graph", keywords: "2d wikilinks", hint: "G G" },
      { id: "eval", label: "Evaluation Lab", group: "System", icon: FlaskConical, href: "/evaluation", keywords: "metrics groundedness mrr", hint: "G E" },
      { id: "settings", label: "Settings", group: "System", icon: Settings, href: "/settings", keywords: "llm groq gemini ollama privacy", hint: "G ," },
      {
        id: "theme",
        label: resolvedTheme === "dark" ? "Switch to Paper Light theme" : "Switch to Obsidian Dark theme",
        group: "Actions",
        icon: SunMoon,
        action: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
        keywords: "theme dark light",
      },
      {
        id: "shortcuts",
        label: "Show keyboard shortcuts",
        group: "Actions",
        icon: Keyboard,
        action: () => setShortcutsOpen(true),
        keywords: "hotkeys help",
      },
    ],
    [resolvedTheme, setTheme]
  );

  const grouped = useMemo(() => {
    const order: PaletteCommand["group"][] = ["Workspace", "Discovery", "System", "Actions"];
    return order.map((group) => ({
      group,
      items: commands.filter((c) => c.group === group),
    }));
  }, [commands]);

  useEffect(() => {
    let awaitingGo = false;
    let goTimer: ReturnType<typeof setTimeout> | undefined;

    const handleCustomOpen = () => setOpen(true);
    const handleCustomShortcuts = () => setShortcutsOpen(true);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (isTypingElement(e.target)) return;

      if (e.key === "?" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();
      if (awaitingGo) {
        awaitingGo = false;
        if (goTimer) clearTimeout(goTimer);
        const target = GOTO_ROUTES[key];
        if (target) {
          e.preventDefault();
          router.push(target);
        }
        return;
      }
      if (key === "g") {
        awaitingGo = true;
        goTimer = setTimeout(() => {
          awaitingGo = false;
        }, 1200);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("secondbrain:open-palette", handleCustomOpen);
    window.addEventListener("secondbrain:open-shortcuts", handleCustomShortcuts);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("secondbrain:open-palette", handleCustomOpen);
      window.removeEventListener("secondbrain:open-shortcuts", handleCustomShortcuts);
      if (goTimer) clearTimeout(goTimer);
    };
  }, [router]);

  const execute = (cmd: PaletteCommand) => {
    setOpen(false);
    if (cmd.href) router.push(cmd.href);
    else cmd.action?.();
  };

  return (
    <>
      {triggerVariant === "sidebar" && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open quick switcher"
          className={cn(
            "flex h-8 w-full items-center gap-2 rounded-md border border-sidebar-border bg-background/80 px-2.5 text-[12.5px] text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground",
            className
          )}
        >
          <Search className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 truncate text-left">Quick switcher…</span>
          <kbd className="rounded border border-border bg-surface-inset px-1 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
            ⌘K
          </kbd>
        </button>
      )}

      {triggerVariant === "icon" && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open quick switcher"
          className={cn(
            "grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
            className
          )}
        >
          <Search className="h-4 w-4" />
        </button>
      )}

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Jump to workspace view, note, or command…" />
        <CommandList className="themed-scroll">
          <CommandEmpty>No matches found.</CommandEmpty>
          {grouped.map((g, idx) => (
            <div key={g.group}>
              {idx > 0 && <CommandSeparator />}
              <CommandGroup heading={g.group}>
                {g.items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={`${item.label} ${item.keywords ?? ""}`}
                    onSelect={() => execute(item)}
                    className="gap-2.5"
                  >
                    <item.icon className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{item.label}</span>
                    {item.hint && (
                      <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                        {item.hint}
                      </span>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            </div>
          ))}
        </CommandList>
      </CommandDialog>

      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>
              Press{" "}
              <kbd className="rounded border border-border bg-surface-inset px-1.5 py-0.5 font-mono text-[11px] font-semibold">
                G
              </kbd>{" "}
              then a key to jump anywhere in your vault.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {["General", "Navigation"].map((groupName) => (
              <div key={groupName}>
                <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {groupName}
                </div>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {SHORTCUTS.filter((s) => s.group === groupName).map((s) => (
                    <li
                      key={s.label}
                      className="flex items-center justify-between gap-4 px-3 py-2 text-[13px]"
                    >
                      <span>{s.label}</span>
                      <span className="flex items-center gap-1">
                        {s.keys.map((k, kIdx) => (
                          <kbd
                            key={kIdx}
                            className="min-w-[24px] rounded border border-border bg-surface-inset px-1.5 py-0.5 text-center font-mono text-[10.5px] font-semibold text-muted-foreground"
                          >
                            {k}
                          </kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
