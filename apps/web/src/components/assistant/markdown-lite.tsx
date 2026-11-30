import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

function inline(text: string, keyPrefix: string): ReactNode[] {
  const pieces = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return pieces.filter(Boolean).map((piece, index) => {
    const key = `${keyPrefix}-${index}`;
    if (piece.startsWith("**") && piece.endsWith("**") && piece.length > 4) {
      return (
        <strong key={key} className="font-semibold text-foreground">
          {piece.slice(2, -2)}
        </strong>
      );
    }
    if (piece.startsWith("`") && piece.endsWith("`") && piece.length > 2) {
      return (
        <code
          key={key}
          className="rounded-md border border-border bg-surface px-1 py-0.5 font-mono text-[0.9em] text-foreground-soft"
        >
          {piece.slice(1, -1)}
        </code>
      );
    }
    return <span key={key}>{piece}</span>;
  });
}

type Block =
  | { type: "paragraph"; lines: string[] }
  | { type: "heading"; level: 2 | 3 | 4; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "rule" };

function parse(source: string): Block[] {
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push({ type: "paragraph", lines: [...paragraph] });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ type: "list", ordered: list.ordered, items: [...list.items] });
      list = null;
    }
  };
  const flush = () => {
    flushParagraph();
    flushList();
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    if (/^---+$/.test(trimmed)) {
      flush();
      blocks.push({ type: "rule" });
      continue;
    }
    const heading = /^(#{2,4})\s+(.+)$/.exec(trimmed);
    if (heading) {
      flush();
      const marker = heading[1] ?? "##";
      const level = Math.max(2, Math.min(4, marker.length)) as 2 | 3 | 4;
      blocks.push({ type: "heading", level, text: heading[2] ?? "" });
      continue;
    }
    if (/^\*\*[^*]+\*\*$/.test(trimmed)) {
      flush();
      blocks.push({ type: "heading", level: 3, text: trimmed.slice(2, -2) });
      continue;
    }
    const bullet = /^[-•]\s+(.+)$/.exec(trimmed);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet?.[1] ?? numbered?.[1]) as string);
      continue;
    }
    if (list) flushList();
    paragraph.push(trimmed);
  }
  flush();
  return blocks;
}

export function MarkdownLite({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const blocks = parse(text);
  return (
    <div className={cn("space-y-3.5 text-[13.5px] leading-[1.72] text-foreground-soft", className)}>
      {blocks.map((block, index) => {
        const key = `block-${index}`;
        if (block.type === "heading") {
          if (block.level === 2) {
            return (
              <h2
                key={key}
                className="font-display text-[21px] font-medium leading-snug tracking-[-0.02em] text-foreground"
              >
                {inline(block.text, key)}
              </h2>
            );
          }
          return (
            <h3
              key={key}
              className={cn(
                "pt-1 text-[12px] font-semibold uppercase tracking-[0.1em] text-foreground",
                block.level === 4 && "text-[11px]",
              )}
            >
              {inline(block.text, key)}
            </h3>
          );
        }
        if (block.type === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return (
            <Tag
              key={key}
              className={cn(
                "space-y-1.5 pl-5",
                block.ordered ? "list-decimal" : "list-disc",
                "marker:text-muted-2",
              )}
            >
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-${itemIndex}`} className="pl-0.5">
                  {inline(item, `${key}-${itemIndex}`)}
                </li>
              ))}
            </Tag>
          );
        }
        if (block.type === "rule") {
          return <hr key={key} className="my-5 border-border" />;
        }
        return (
          <p key={key} className="whitespace-pre-wrap">
            {block.lines.map((line, lineIndex) => (
              <span key={`${key}-${lineIndex}`}>
                {inline(line, `${key}-${lineIndex}`)}
                {lineIndex < block.lines.length - 1 ? <br /> : null}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
