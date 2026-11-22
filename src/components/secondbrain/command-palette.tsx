"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Compass,
  FileText,
  FlaskConical,
  Keyboard,
  MessageSquareText,
  Network,
  Search,
  Settings,
  SunMoon,
  type LucideIcon,
} from "lucide-react";
import { openSettingsModal } from "@/components/secondbrain/settings-dialog";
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
  { keys: ["⌘", ","], label: "Open Settings modal", group: "General" },
  { keys: ["⌘", "\\"], label: "Toggle vault notes pane", group: "General" },
  { keys: ["⌘", "I"], label: "Toggle note links & details inspector", group: "General" },
  { keys: ["?"], label: "Show keyboard shortcuts", group: "General" },
  { keys: ["Esc"], label: "Close modal or palette", group: "General" },
  { keys: ["G", "W"], label: "Go to Workspace (Notes & Search)", group: "Navigation" },
  { keys: ["G", "A"], label: "Go to Ask AI (RAG)", group: "Navigation" },
  { keys: ["G", "D"], label: "Go to Discover (Connections & Insights)", group: "Navigation" },
  { keys: ["G", "G"], label: "Go to 2D Graph View", group: "Navigation" },
  { keys: ["G", "E"], label: "Go to Evaluation Lab", group: "Navigation" },
];

const GOTO_ROUTES: Record<string, string> = {
  w: "/",
  a: "/ask",
  d: "/discover",
  g: "/graph",
  e: "/evaluation",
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
  group: "Views" | "Actions";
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
      {
        id: "workspace",
        label: "Workspace (Notes & Search)",
        group: "Views",
        icon: FileText,
        href: "/",
        keywords: "notes obsidian markdown editor files",
        hint: "G W",
      },
      {
        id: "ask",
        label: "Ask AI (RAG)",
        group: "Views",
        icon: MessageSquareText,
        href: "/ask",
        keywords: "chat citations llama streaming",
        hint: "G A",
      },
      {
        id: "discover",
        label: "Discover (Connections & Insights)",
        group: "Views",
        icon: Compass,
        href: "/discover",
        keywords: "related notes links clusters summaries",
        hint: "G D",
      },
      {
        id: "graph",
        label: "Knowledge Graph",
        group: "Views",
        icon: Network,
        href: "/graph",
        keywords: "2d wikilinks minimap canvas",
        hint: "G G",
      },
      {
        id: "eval",
        label: "Evaluation Lab",
        group: "Views",
        icon: FlaskConical,
        href: "/evaluation",
        keywords: "metrics groundedness mrr section 5",
        hint: "G E",
      },
      {
        id: "search-compare",
        label: "Compare Search (Semantic vs. FTS5)",
        group: "Actions",
        icon: Search,
        keywords: "semantic keyword fts5 compare",
        action: () => {
          router.push("/?compare=1");
          window.dispatchEvent(new Event("secondbrain:open-search-compare"));
        },
      },
      {
        id: "settings",
        label: "Open Settings",
        group: "Actions",
        icon: Settings,
        keywords: "llm groq gemini ollama privacy api keys",
        hint: "⌘ ,",
        action: () => openSettingsModal(),
      },
      {
        id: "theme",
        label:
          resolvedTheme === "dark" ? "Switch to Paper Light theme" : "Switch to Obsidian Dark theme",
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
    [resolvedTheme, setTheme, router]
  );

  const grouped = useMemo(() => {
    const order: PaletteCommand["group"][] = ["Views", "Actions"];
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
          <span className="flex-1 truncate text-left">Quick jump…</span>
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
        <CommandInput placeholder="Jump to view, search compare, or command…" />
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
              then a key to jump anywhere in your Second Brain.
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
