"use client";

import React from "react";
import {
  decodeHtmlEntities,
  isSafeHref,
  replaceChunkIdsForDisplay,
} from "@/lib/assistant/markdown";
import type { ValidatedSource } from "@/lib/assistant/types";

interface MarkdownContentProps {
  content: string;
  sources?: ValidatedSource[];
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const cleaned = decodeHtmlEntities(text).replace(/<br\s*\/?>/gi, " · ");
  const nodes: React.ReactNode[] = [];
  // Matches: [label](url), <https://...>, `code`, **bold**, *italic*, or bare https:// URLs
  const tokenRe =
    /(\[[^\]]+\]\([^)]+\)|<https?:\/\/[^>\s]+>|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|https?:\/\/[^\s)<>]+)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let part = 0;

  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(cleaned.slice(lastIdx, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${part++}`;

    if (token.startsWith("<http") && token.endsWith(">")) {
      const url = token.slice(1, -1);
      if (isSafeHref(url)) {
        nodes.push(
          <a
            key={key}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-line-strong underline-offset-2 transition-colors hover:text-accent break-all"
          >
            {url}
          </a>,
        );
      } else {
        nodes.push(url);
      }
    } else if (token.startsWith("[") && token.includes("](")) {
      const splitIdx = token.indexOf("](");
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeHref(href)) {
        const external = href.startsWith("http");
        nodes.push(
          <a
            key={key}
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
            className="underline decoration-line-strong underline-offset-2 transition-colors hover:text-accent break-words"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(label);
      }
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-tint px-1.5 py-0.5 font-mono text-[12.5px] text-fg break-words"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-fg">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("http") && isSafeHref(token)) {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-line-strong underline-offset-2 transition-colors hover:text-accent break-all"
        >
          {token}
        </a>,
      );
    } else {
      nodes.push(token);
    }

    lastIdx = match.index + token.length;
  }

  if (lastIdx < cleaned.length) {
    nodes.push(cleaned.slice(lastIdx));
  }

  return nodes;
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|");
}

function isTableSeparator(line: string): boolean {
  return /^\|[\s:-]+(\|[\s:-]+)*\|?$/.test(line.trim());
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function MarkdownContent({ content, sources }: MarkdownContentProps) {
  const display = replaceChunkIdsForDisplay(content, sources);
  const lines = display.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block (also handles unclosed fence gracefully while streaming)
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`b-${blockKey++}`}
          className="my-3 max-w-full overflow-x-auto rounded-lg border border-line bg-tint/60 p-3 font-mono text-[12.5px] leading-[1.6] text-fg"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Markdown table (only when model emits one — keep compact & horizontally contained)
    if (
      isTableRow(line) &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(splitTableCells(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          className="my-2.5 max-w-full overflow-x-auto rounded-lg border border-line"
        >
          <table className="w-full min-w-[260px] border-collapse text-left text-[12px] leading-snug">
            <thead>
              <tr className="border-b border-line bg-tint/60">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-2 py-1.5 font-medium text-fg whitespace-normal break-words"
                  >
                    {renderInline(h, `th-${blockKey}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-b border-line last:border-b-0">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className="px-2 py-1.5 align-top text-muted whitespace-normal break-words"
                    >
                      {renderInline(cell, `td-${blockKey}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Horizontal rule (---, ***, ___)
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(
        <hr key={`b-${blockKey++}`} className="my-3 border-0 border-t border-line" />,
      );
      i++;
      continue;
    }

    // Headings (# / ## / ### / ####)
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingClass =
        level <= 2
          ? "mt-4 mb-1.5 text-[14.5px] font-semibold tracking-tight text-fg first:mt-0"
          : "mt-3.5 mb-1 text-[14px] font-semibold text-fg first:mt-0";
      blocks.push(
        <p key={`b-${blockKey++}`} className={headingClass}>
          {renderInline(headingMatch[2], `h-${blockKey}`)}
        </p>,
      );
      i++;
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={`b-${blockKey++}`}
          className="my-2.5 list-disc space-y-1.5 pl-4.5 text-fg/95 marker:text-subtle"
        >
          {items.map((item, idx) => (
            <li key={idx} className="pl-0.5 leading-[1.65]">
              {renderInline(item, `ul-${blockKey}-${idx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    const olStartMatch = line.match(/^\s*(\d+)\.\s+/);
    if (olStartMatch) {
      const startNum = Number(olStartMatch[1]) || 1;
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={`b-${blockKey++}`}
          start={startNum}
          className="my-2.5 list-decimal space-y-1.5 pl-4.5 text-fg/95 marker:text-subtle"
        >
          {items.map((item, idx) => (
            <li key={idx} className="pl-0.5 leading-[1.65]">
              {renderInline(item, `ol-${blockKey}-${idx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].match(/^#{1,4}\s+/) &&
      !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(
        isTableRow(lines[i]) &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p
        key={`b-${blockKey++}`}
        className="my-2.5 leading-[1.65] first:mt-0 last:mb-0"
      >
        {renderInline(paraLines.join(" "), `p-${blockKey}`)}
      </p>,
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-1.5 text-[14px] leading-[1.65] break-words">
      {blocks}
    </div>
  );
}
