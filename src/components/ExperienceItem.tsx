"use client";

import { ArrowUpRight, ChevronDown, GitMerge } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";
import type { ContributionItem, PullRequestItem } from "@/data/portfolio";

function PullRequestRow({
  pr,
  defaultExpanded = false,
}: {
  pr: PullRequestItem;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const panelId = useId();

  return (
    <li className="py-1">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="group flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-start transition-colors hover:bg-tint/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <GitMerge
            className="h-4 w-4 shrink-0 text-[#8250df] dark:text-[#a371f7]"
            aria-hidden="true"
          />
          <span className="truncate text-[14px] font-medium text-fg">
            {pr.title}
          </span>
          <span className="shrink-0 font-mono text-xs text-subtle tabular-nums">
            #{pr.number}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span className="hidden items-center gap-1.5 font-mono text-[11px] text-[#8250df] dark:text-[#a371f7] sm:inline-flex">
            <span
              className="h-1.5 w-1.5 rounded-full bg-current"
              aria-hidden="true"
            />
            Merged · {pr.mergedAt}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-subtle transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
              expanded ? "rotate-180 text-fg" : ""
            }`}
            aria-hidden="true"
          />
        </div>
      </button>

      <div
        id={panelId}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
          expanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
        aria-hidden={!expanded}
      >
        <div className="overflow-hidden">
          <div className="space-y-2 pb-2.5 pe-2 ps-8.5 pt-1">
            <p className="text-[11px] font-mono text-[#8250df] dark:text-[#a371f7] sm:hidden">
              Merged · {pr.mergedAt}
            </p>
            <p className="text-[13.5px] leading-[1.6] text-muted">
              {pr.description}
            </p>
            <a
              href={pr.url}
              target="_blank"
              rel="noreferrer"
              tabIndex={expanded ? 0 : -1}
              className="link inline-flex min-h-11 items-center gap-1 rounded-sm font-mono text-xs text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
            >
              View PR #{pr.number} on GitHub
              <ArrowUpRight className="h-3 w-3 text-subtle" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </li>
  );
}

export function ExperienceRow({
  item,
  defaultExpandedFirstPr = false,
}: {
  item: ContributionItem;
  defaultExpandedFirstPr?: boolean;
}) {
  return (
    <li className="border-t border-line pt-8 first:border-t-0 first:pt-0">
      <div className="space-y-4">
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="flex items-start gap-3.5">
            <Image
              src={item.logoUrl}
              alt=""
              width={36}
              height={36}
              className="size-9 shrink-0 rounded-lg border border-line bg-tint object-cover"
            />
            <div className="min-w-0">
              <a
                href={item.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="link inline-flex min-h-11 items-center gap-1 rounded-sm text-[16px] font-medium tracking-[-0.015em] text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
              >
                {item.company}
                <ArrowUpRight
                  className="h-3.5 w-3.5 text-subtle"
                  aria-hidden="true"
                />
              </a>
              <p className="text-[13.5px] text-muted">{item.role}</p>
            </div>
          </div>

          <p className="font-mono text-xs text-subtle tabular-nums sm:shrink-0 sm:pt-0.5 sm:text-end">
            {item.period}
          </p>
        </div>

        <p className="text-[14.5px] leading-[1.6] text-muted">
          {item.productSummary}
        </p>

        <ul
          aria-label={`${item.company} pull requests`}
          className="divide-y divide-line border-y border-line"
        >
          {item.prs.map((pr, index) => (
            <PullRequestRow
              key={pr.number}
              pr={pr}
              defaultExpanded={defaultExpandedFirstPr && index === 0}
            />
          ))}
        </ul>

        <p className="font-mono text-xs text-subtle">
          {item.stack.join(" · ")}
        </p>
      </div>
    </li>
  );
}
