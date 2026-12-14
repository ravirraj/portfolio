"use client";

import { useEffect, useState } from "react";
import {
  consumeProjectReturn,
  type ProjectFilter,
} from "@/lib/project-navigation";
import type { ProjectMeta } from "@/lib/projects";
import { ProjectCard } from "./ProjectCard";

const CATEGORIES: ProjectFilter[] = [
  "All",
  "Systems",
  "Full-Stack",
];

export function ProjectsFilterGrid({
  projects,
}: {
  projects: ProjectMeta[];
}) {
  const [active, setActive] = useState<ProjectFilter>("All");

  useEffect(() => {
    const restored = consumeProjectReturn(window.location.pathname);
    if (!restored) return;
    if (restored.filter) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restores category filter when returning from a project
      setActive(restored.filter);
    }
    const targetY = restored.scrollY;
    const id = requestAnimationFrame(() => {
      window.scrollTo(0, targetY);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const filtered =
    active === "All"
      ? projects
      : projects.filter((p) => p.category === active);

  return (
    <div className="space-y-10">
      <div
        role="group"
        aria-label="Filter projects by category"
        className="flex flex-wrap gap-2"
      >
        {CATEGORIES.map((category) => {
          const isSelected = active === category;
          return (
            <button
              key={category}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setActive(category)}
              className={`pressable min-h-11 min-w-11 rounded-[9px] border px-3 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9 sm:min-w-0 ${
                isSelected
                  ? "border-line-strong bg-fg text-bg"
                  : "border-line bg-tint text-muted hover:border-line-strong hover:text-fg"
              }`}
            >
              {category}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-line bg-card p-8 text-center text-sm text-muted">
          No projects in this category yet.
        </p>
      ) : (
        <div
          key={active}
          className="filter-grid-enter grid grid-cols-1 gap-x-10 gap-y-10 sm:grid-cols-2 [&>*:last-child:nth-child(odd)]:sm:col-span-2"
        >
          {filtered.map((project) => (
            <ProjectCard
              key={project.slug}
              project={project}
              activeFilter={active}
            />
          ))}
        </div>
      )}
    </div>
  );
}
