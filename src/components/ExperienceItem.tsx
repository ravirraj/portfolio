"use client";

import { ArrowUpRight, ChevronDown, GitMerge } from "lucide-react";
import Image from "next/image";
import { useId, useState } from "react";
import type { ContributionItem, PullRequestItem } from "@/data/portfolio";

function PullRequestRow({ pr }: { pr: PullRequestItem }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();

  return (
    <li>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-start transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-tint/50"
      >
        <div className="flex min-w-0 items-baseline gap-2.5">
          <GitMerge
            className="h-3.5 w-3.5 shrink-0 translate-y-[2px] text-[#8250df] dark:text-[#a371f7]"
            aria-hidden="true"
          />
          <span className="text-[14px] leading-snug font-medium text-fg">
            {pr.title}{" "}
            <span className="font-mono text-xs font-normal text-subtle tabular-nums">
              #{pr.number}
            </span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#8250df] dark:text-[#a371f7]">
            <span
              className="h-1.5 w-1.5 rounded-full bg-current"
              aria-hidden="true"
            />
            Merged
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
          <div className="space-y-2 pb-3 pe-2 ps-8 pt-0.5">
            <p className="text-[13.5px] leading-[1.6] text-muted">
              {pr.description}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
              <span className="text-subtle">Merged {pr.mergedAt}</span>
              <span aria-hidden="true" className="text-subtle">
                ·
              </span>
              <a
                href={pr.url}
                target="_blank"
                rel="noreferrer"
                tabIndex={expanded ? 0 : -1}
                className="link inline-flex min-h-11 items-center gap-1 rounded-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
              >
                View PR #{pr.number} on GitHub
                <ArrowUpRight
                  className="h-3 w-3 text-subtle"
                  aria-hidden="true"
                />
              </a>
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

export function ExperienceRow({ item }: { item: ContributionItem }) {
  return (
    <li className="border-t border-line pt-7 first:border-t-0 first:pt-0">
      <div className="space-y-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="flex items-start gap-3">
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
                className="link inline-flex min-h-11 items-center gap-1 rounded-sm text-[15.5px] font-medium tracking-[-0.015em] text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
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

        <p className="text-[14px] leading-[1.6] text-muted">
          {item.productSummary}
        </p>

        <ul
          aria-label={`${item.company} pull requests`}
          className="divide-y divide-line border-y border-line"
        >
          {item.prs.map((pr) => (
            <PullRequestRow key={pr.number} pr={pr} />
          ))}
        </ul>

        <p className="font-mono text-xs text-subtle">
          {item.stack.join(" · ")}
        </p>
      </div>
    </li>
  );
}
