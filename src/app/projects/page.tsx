import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ProjectsFilterGrid } from "@/components/ProjectsFilterGrid";
import { getAllProjects } from "@/lib/projects";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "Selected full-stack, systems, and design engineering projects.",
};

export default function ProjectsPage() {
  const projects = getAllProjects();

  return (
    <div className="mx-auto max-w-[760px] px-5 pt-20 pb-10 sm:px-8 sm:pt-28">
      <Link
        href="/"
        className="link mb-10 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back home
      </Link>

      <div className="mb-10 space-y-3">
        <p className="eyebrow">Projects</p>
        <h1 className="text-[28px] font-medium tracking-[-0.03em] text-fg sm:text-[36px]">
          Things I&apos;ve built
        </h1>
        <p className="max-w-[540px] text-[15px] leading-[1.7] text-muted">
          A collection of production systems, developer tools, and UI
          primitives I&apos;ve architected and shipped.
        </p>
      </div>

      <ProjectsFilterGrid projects={projects} />
    </div>
  );
}
