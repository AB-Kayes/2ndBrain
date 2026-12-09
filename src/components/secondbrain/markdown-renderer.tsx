"use client";

import { Fragment, useEffect, useMemo, useRef, type ReactNode } from "react";
import Link from "next/link";
import type { CitationItem, OutgoingLink } from "@/lib/api";
import { cn } from "@/lib/utils";

interface PlatformMarkdownProps {
  content: string;
  className?: string;
  outgoingLinks?: OutgoingLink[];
  citations?: CitationItem[];
  activeCitationIndex?: number | null;
  onCitationClick?: (index: number) => void;
  onWikilinkClick?: (targetTitle: string, resolvedNoteId: string | null) => void;
  highlightSnippet?: string | null;
}

function stripFrontmatter(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) return normalized;
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx === -1) return normalized;
  return normalized.slice(endIdx + 5);
}

interface Block {
  kind: "h1" | "h2" | "h3" | "h4" | "code" | "blockquote" | "ul" | "ol" | "hr" | "p";
  text: string;
  items?: string[];
  lang?: string;
}

function parseBlocks(markdown: string): Block[] {
  const lines = stripFrontmatter(markdown).split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", text: codeLines.join("\n"), lang });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: "hr", text: "" });
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({ kind: `h${level}`, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "blockquote", text: quoteLines.join("\n") });
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ul", text: items.join("\n"), items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      blocks.push({ kind: "ol", text: items.join("\n"), items });
      continue;
    }

    // Paragraph (gather contiguous text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,4}\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ kind: "p", text: paraLines.join("\n") });
  }

  return blocks;
}

const INLINE_TOKEN_RE =
  /(\[\[[^\]]+\]\]|\[(\d+)\]|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|#([A-Za-z0-9_/-]+))/g;

export function PlatformMarkdown({
  content,
  className,
  outgoingLinks,
  citations,
  activeCitationIndex,
  onCitationClick,
  onWikilinkClick,
  highlightSnippet,
}: PlatformMarkdownProps) {
  const highlightRef = useRef<HTMLDivElement>(null);

  const linkResolutionMap = useMemo(() => {
    const map = new Map<string, string | null>();
    if (outgoingLinks) {
      for (const link of outgoingLinks) {
        map.set(link.target_title.toLowerCase(), link.resolved_note_id);
      }
    }
    return map;
  }, [outgoingLinks]);

  const citationMap = useMemo(() => {
    const map = new Map<number, CitationItem>();
    if (citations) {
      for (const c of citations) map.set(c.index, c);
    }
    return map;
  }, [citations]);

  const blocks = useMemo(() => parseBlocks(content), [content]);

  const highlightCandidates = useMemo(() => {
    if (!highlightSnippet) return [];
    const lines = highlightSnippet
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) =>
        line
          .trim()
          .replace(/^```[a-zA-Z0-9_-]*$/, "")
          .replace(/^#+\s*/, "")
          .replace(/^[-*+]\s+/, "")
          .replace(/^\d+\.\s+/, "")
          .replace(/^>\s*/, "")
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase()
      )
      .filter((line) => line.length >= 12 && !/^<a\s+id=/.test(line) && !/^---+$/.test(line));

    // Prefer longer, more specific lines (e.g. body/code lines) before short headings
    const unique = Array.from(new Set(lines));
    return unique.sort((a, b) => b.length - a.length);
  }, [highlightSnippet]);

  const highlightedBlockIdx = useMemo(() => {
    if (highlightCandidates.length === 0) return -1;
    const normalizedBlocks = blocks.map((b) =>
      b.text.replace(/\s+/g, " ").trim().toLowerCase()
    );

    for (const candidate of highlightCandidates) {
      const needle = candidate.slice(0, 72);
      const found = normalizedBlocks.findIndex(
        (textNorm) =>
          textNorm.length > 0 &&
          (textNorm.includes(needle) ||
            (textNorm.length >= 20 && needle.includes(textNorm.slice(0, 48))))
      );
      if (found !== -1) return found;
    }
    return -1;
  }, [blocks, highlightCandidates]);

  useEffect(() => {
    if (highlightedBlockIdx < 0) return;
    const raf = requestAnimationFrame(() => {
      highlightRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(raf);
  }, [highlightedBlockIdx, highlightSnippet]);

  const renderInline = (text: string): ReactNode[] => {
    const nodes: ReactNode[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    const re = new RegExp(INLINE_TOKEN_RE.source, "g");

    while ((match = re.exec(text)) !== null) {
      if (match.index > lastIndex) {
        nodes.push(text.slice(lastIndex, match.index));
      }
      const token = match[0];
      const key = `${match.index}-${token}`;

      if (token.startsWith("[[") && token.endsWith("]]")) {
        const inner = token.slice(2, -2);
        const [targetPart, alias] = inner.split("|");
        const [targetTitle] = targetPart.split("#");
        const cleanTarget = targetTitle.trim();
        const displayLabel = (alias || cleanTarget).trim();
        const resolvedId = linkResolutionMap.get(cleanTarget.toLowerCase()) ?? null;

        if (resolvedId && !onWikilinkClick) {
          nodes.push(
            <Link
              key={key}
              href={`/?note=${encodeURIComponent(resolvedId)}`}
              className="inline-flex items-center rounded bg-primary-soft px-1.5 py-0.5 text-[0.9em] font-medium text-primary underline-offset-2 hover:underline"
            >
              {displayLabel}
            </Link>
          );
        } else {
          nodes.push(
            <button
              key={key}
              type="button"
              onClick={() => onWikilinkClick?.(cleanTarget, resolvedId)}
              className={cn(
                "inline-flex items-center rounded px-1.5 py-0.5 text-[0.9em] font-medium transition-colors",
                resolvedId
                  ? "bg-primary-soft text-primary hover:underline"
                  : "bg-surface-inset text-muted-foreground hover:text-foreground"
              )}
              title={resolvedId ? `Open "${cleanTarget}"` : `Unresolved wikilink: ${cleanTarget}`}
            >
              {displayLabel}
            </button>
          );
        }
      } else if (match[2]) {
        const idx = Number(match[2]);
        const cite = citationMap.get(idx);
        if (cite) {
          const isSelected = activeCitationIndex === idx;
          nodes.push(
            <button
              key={key}
              type="button"
              onClick={() => onCitationClick?.(idx)}
              title={`${cite.title} (${Math.round(cite.score * 100)}% similarity)`}
              className={cn(
                "mx-0.5 inline-flex h-5 min-w-[20px] -translate-y-0.5 items-center justify-center rounded px-1 font-mono text-[10.5px] font-semibold transition-colors",
                isSelected
                  ? "bg-primary text-primary-foreground"
                  : "bg-primary-soft text-primary hover:bg-primary hover:text-primary-foreground"
              )}
            >
              {idx}
            </button>
          );
        } else {
          nodes.push(token);
        }
      } else if (token.startsWith("`") && token.endsWith("`")) {
        nodes.push(
          <code
            key={key}
            className="rounded border border-border/70 bg-surface-inset px-1.5 py-0.5 font-mono text-[0.86em] text-foreground"
          >
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith("**") && token.endsWith("**")) {
        nodes.push(
          <strong key={key} className="font-semibold text-foreground">
            {renderInline(token.slice(2, -2))}
          </strong>
        );
      } else if (token.startsWith("*") && token.endsWith("*")) {
        nodes.push(
          <em key={key} className="italic">
            {renderInline(token.slice(1, -1))}
          </em>
        );
      } else if (match[3] && match[4]) {
        nodes.push(
          <a
            key={key}
            href={match[4]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2 hover:opacity-80"
          >
            {match[3]}
          </a>
        );
      } else if (match[5]) {
        nodes.push(
          <span
            key={key}
            className="inline-flex items-center rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[0.82em] text-primary"
          >
            #{match[5]}
          </span>
        );
      } else {
        nodes.push(token);
      }

      lastIndex = re.lastIndex;
    }

    if (lastIndex < text.length) {
      nodes.push(text.slice(lastIndex));
    }
    return nodes;
  };

  return (
    <div className={cn("space-y-3.5 text-[14.5px] leading-relaxed text-foreground", className)}>
      {blocks.map((block, idx) => {
        const isHighlighted = idx === highlightedBlockIdx;
        const wrapHighlight = (el: ReactNode) =>
          isHighlighted ? (
            <div
              key={idx}
              ref={highlightRef}
              className="rounded-md border border-primary/40 bg-primary-soft/60 px-3 py-2 ring-1 ring-primary/20"
            >
              {el}
            </div>
          ) : (
            <Fragment key={idx}>{el}</Fragment>
          );

        switch (block.kind) {
          case "h1":
            return wrapHighlight(
              <h1 className="mt-4 border-b border-border/70 pb-1.5 text-xl font-semibold tracking-tight">
                {renderInline(block.text)}
              </h1>
            );
          case "h2":
            return wrapHighlight(
              <h2 className="mt-4 text-lg font-semibold tracking-tight">
                {renderInline(block.text)}
              </h2>
            );
          case "h3":
            return wrapHighlight(
              <h3 className="mt-3 text-base font-semibold tracking-tight">
                {renderInline(block.text)}
              </h3>
            );
          case "h4":
            return wrapHighlight(
              <h4 className="mt-2.5 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                {renderInline(block.text)}
              </h4>
            );
          case "code":
            return wrapHighlight(
              <pre className="overflow-x-auto rounded-md border border-border bg-surface-inset p-3.5 font-mono text-xs leading-relaxed text-foreground">
                <code>{block.text}</code>
              </pre>
            );
          case "blockquote":
            return wrapHighlight(
              <blockquote className="border-l-2 border-primary/60 bg-surface/60 py-1.5 pl-3.5 text-muted-foreground">
                {renderInline(block.text)}
              </blockquote>
            );
          case "ul":
            return wrapHighlight(
              <ul className="list-disc space-y-1 pl-5">
                {(block.items ?? []).map((item, iIdx) => {
                  const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(item);
                  if (taskMatch) {
                    const checked = taskMatch[1].toLowerCase() === "x";
                    return (
                      <li key={iIdx} className="list-none -ml-5 flex items-start gap-2">
                        <span
                          className={cn(
                            "mt-1 inline-block h-3.5 w-3.5 shrink-0 rounded border text-center text-[10px] leading-3",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border-strong"
                          )}
                        >
                          {checked ? "✓" : ""}
                        </span>
                        <span className={cn(checked && "line-through text-muted-foreground")}>
                          {renderInline(taskMatch[2])}
                        </span>
                      </li>
                    );
                  }
                  return <li key={iIdx}>{renderInline(item)}</li>;
                })}
              </ul>
            );
          case "ol":
            return wrapHighlight(
              <ol className="list-decimal space-y-1 pl-5">
                {(block.items ?? []).map((item, iIdx) => (
                  <li key={iIdx}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          case "hr":
            return <hr key={idx} className="my-4 border-border" />;
          default:
            return wrapHighlight(
              <p className="whitespace-pre-wrap">{renderInline(block.text)}</p>
            );
        }
      })}
    </div>
  );
}
