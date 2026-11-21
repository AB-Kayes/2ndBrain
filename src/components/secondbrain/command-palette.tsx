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
import { Button } from "@/components/ui/button";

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

export function CommandPalette() {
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
        label: resolvedTheme === "dark" ? "Switch to Warm Ivory (Light)" : "Switch to Violet Noir (Dark)",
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
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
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
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="hidden h-9 items-center gap-2 rounded-full pl-3 pr-2 text-muted-foreground md:flex"
        aria-label="Open quick switcher"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="text-[12.5px]">Quick jump</span>
        <kbd className="ml-1 rounded border border-border bg-surface-inset px-1.5 py-0.5 font-sans text-[10.5px] font-semibold text-muted-foreground">
          ⌘K
        </kbd>
      </Button>

      <Button
        variant="ghost"
        size="icon"
        className="h-9 w-9 md:hidden"
        onClick={() => setOpen(true)}
        aria-label="Open quick switcher"
      >
        <Search className="h-4 w-4" />
      </Button>

      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Jump to page, note, or action…" />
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
              Press <kbd className="rounded border border-border bg-surface-inset px-1.5 py-0.5 font-sans text-[11px] font-semibold">G</kbd>{" "}
              then a key to jump between workspace sections.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {["General", "Navigation"].map((groupName) => (
              <div key={groupName}>
                <div className="mb-2 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                  {groupName}
                </div>
                <ul className="divide-y divide-border rounded-xl border border-border">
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
                            className="min-w-[24px] rounded border border-border bg-surface-inset px-1.5 py-0.5 text-center font-sans text-[10.5px] font-semibold text-muted-foreground"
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
