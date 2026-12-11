"use client";

import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { ContributionItem } from "@/data/portfolio";

export function ExperienceRow({
  item,
  defaultExpanded = false,
}: {
  item: ContributionItem;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <li className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-tint font-mono text-xs font-semibold text-fg"
            style={
              item.badgeBg || item.badgeFg
                ? {
                    backgroundColor: item.badgeBg,
                    color: item.badgeFg,
                  }
                : undefined
            }
            aria-hidden="true"
          >
            {item.monogram}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {item.url ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  className="link inline-flex min-h-11 items-center gap-1 rounded-sm text-[15.5px] font-medium tracking-[-0.01em] text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
                >
                  {item.company}
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-subtle"
                    aria-hidden="true"
                  />
                </a>
              ) : (
                <h3 className="text-[15.5px] font-medium tracking-[-0.01em] text-fg">
                  {item.company}
                </h3>
              )}
              {item.active && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-tint px-2 py-0.5 font-mono text-[10.5px] font-medium text-fg">
                  <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green opacity-60 motion-reduce:animate-none" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green" />
                  </span>
                  Active
                </span>
              )}
            </div>
            <p className="text-[13.5px] text-muted">
              {item.role}
              <span className="text-subtle"> · {item.location}</span>
            </p>
          </div>
        </div>

        <div className="font-mono text-xs text-subtle tabular-nums sm:shrink-0 sm:text-end">
          <p>{item.mode}</p>
          <p>{item.period}</p>
        </div>
      </div>

      <p className="text-[14.5px] leading-[1.65] text-muted">{item.summary}</p>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="pressable inline-flex min-h-11 items-center gap-2 py-1.5 text-xs font-medium text-subtle hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
        >
          <span className="relative inline-flex size-3.5 items-center justify-center">
            <span className="h-[1px] w-2.5 bg-current" />
            <span
              className={`absolute h-2.5 w-[1px] bg-current transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                expanded ? "scale-y-0" : "scale-y-100"
              }`}
            />
          </span>
          <span>
            {expanded ? "Show less" : `${item.highlights.length} highlights`}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {item.stack.map((tech) => (
            <span
              key={tech}
              className="rounded-md border border-line bg-tint px-2 py-0.5 font-mono text-[11px] text-subtle"
            >
              {tech}
            </span>
          ))}
        </div>
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          expanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
        aria-hidden={!expanded}
      >
        <div className="overflow-hidden">
          <ul className="grid gap-x-8 gap-y-2.5 pt-2 sm:grid-cols-2">
            {item.highlights.map((bullet) => (
              <li
                key={bullet}
                className="flex items-start gap-2.5 text-[13.5px] leading-[1.6] text-muted last:odd:sm:col-span-2"
              >
                <span
                  aria-hidden="true"
                  className="mt-[10px] h-[1px] w-2.5 shrink-0 bg-line-strong"
                />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </li>
  );
}
