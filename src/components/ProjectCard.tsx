"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { MouseEvent } from "react";
import {
  isValidOriginPath,
  type ProjectFilter,
  saveProjectOrigin,
} from "@/lib/project-navigation";
import type { ProjectMeta } from "@/lib/projects";

export function ProjectCard({
  project,
  activeFilter,
}: {
  project: ProjectMeta;
  activeFilter?: ProjectFilter;
}) {
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    const pathname = window.location.pathname;
    if (!isValidOriginPath(pathname)) return;
    saveProjectOrigin({
      path: pathname,
      scrollY: window.scrollY,
      filter: activeFilter,
      slug: project.slug,
    });
  };

  return (
    <Link
      href={`/projects/${project.slug}`}
      onClick={handleClick}
      className="group -m-2 flex flex-col justify-between rounded-xl p-2 transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:active:scale-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-tint/40"
    >
      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h3 className="text-[15.5px] font-medium tracking-[-0.01em] text-fg">
              {project.title}
            </h3>
            <ArrowUpRight
              className="h-3.5 w-3.5 text-subtle opacity-50 transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:opacity-100"
              aria-hidden="true"
            />
          </div>
          <span className="font-mono text-xs text-subtle tabular-nums">
            {project.year}
          </span>
        </div>

        <p className="text-[14px] leading-[1.65] text-muted">
          {project.tagline}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        {project.stack.slice(0, 4).map((tech) => (
          <span
            key={tech}
            className="rounded-md border border-line bg-tint px-2 py-0.5 font-mono text-[11px] text-subtle transition-colors group-hover:border-line-strong group-hover:text-muted"
          >
            {tech}
          </span>
        ))}
      </div>
    </Link>
  );
}
