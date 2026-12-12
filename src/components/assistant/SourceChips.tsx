"use client";

import { ArrowUpRight } from "lucide-react";
import { deduplicateSources } from "@/lib/assistant/markdown";
import type { ValidatedSource } from "@/lib/assistant/types";

interface SourceChipsProps {
  sources?: ValidatedSource[];
}

export function SourceChips({ sources }: SourceChipsProps) {
  if (!sources || sources.length === 0) return null;

  const { items: displaySources } = deduplicateSources(sources);
  if (displaySources.length === 0) return null;

  return (
    <div className="pt-1.5">
      <p className="mb-1.5 font-mono text-[10.5px] uppercase tracking-wider text-subtle">
        Sources
      </p>
      <div className="flex flex-wrap gap-1.5">
        {displaySources.map((src) => {
          const external = src.url.startsWith("http");
          return (
            <a
              key={`${src.url}-${src.citationNumber}`}
              href={src.url}
              target={external ? "_blank" : undefined}
              rel={external ? "noopener noreferrer" : undefined}
              title={
                src.chunkCount > 1
                  ? `${src.label} (${src.chunkCount} excerpts)`
                  : src.label
              }
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-bg px-2 py-0.5 font-mono text-[11px] leading-snug text-muted transition-colors hover:border-line-strong hover:text-fg"
            >
              <span className="shrink-0 whitespace-nowrap text-subtle">
                [{src.citationNumber}]
              </span>
              <span className="min-w-0 truncate">{src.label}</span>
              {external && (
                <ArrowUpRight
                  className="h-3 w-3 shrink-0 text-subtle"
                  aria-hidden="true"
                />
              )}
            </a>
          );
        })}
      </div>
    </div>
  );
}
