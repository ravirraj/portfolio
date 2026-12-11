import { ArrowLeft, ArrowUpRight, Code2 } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import { mdxComponents } from "@/components/mdx-components";
import { getAllProjects, getProjectBySlug } from "@/lib/projects";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  return getAllProjects().map((project) => ({
    slug: project.slug,
  }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const project = getProjectBySlug(slug);
  if (!project) return { title: "Project not found" };

  return {
    title: project.title,
    description: project.tagline,
    openGraph: {
      title: project.title,
      description: project.tagline,
      images: [project.image],
    },
  };
}

export default async function ProjectDetailPage({ params }: Props) {
  const { slug } = await params;
  const project = getProjectBySlug(slug);
  if (!project) notFound();

  return (
    <article className="mx-auto max-w-[760px] px-5 pt-20 pb-16 sm:px-8 sm:pt-28">
      <Link
        href="/projects"
        className="link mb-10 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-fg"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to projects
      </Link>

      <header className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-subtle">
          <span>{project.year}</span>
          <span aria-hidden="true">·</span>
          <span>{project.category}</span>
          <span aria-hidden="true">·</span>
          <span>{project.role}</span>
        </div>

        <h1 className="text-[28px] font-medium tracking-[-0.03em] text-fg sm:text-[38px]">
          {project.title}
        </h1>

        <p className="text-[15px] leading-[1.7] text-muted sm:text-base">
          {project.tagline}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {project.liveUrl && (
            <a
              href={project.liveUrl}
              target="_blank"
              rel="noreferrer"
              className="pressable inline-flex items-center gap-1.5 rounded-[9px] bg-fg px-3.5 py-2 text-xs font-medium text-bg hover:opacity-90"
            >
              Live demo
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
          {project.repoUrl && (
            <a
              href={project.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="pressable inline-flex items-center gap-1.5 rounded-[9px] border border-line bg-tint px-3.5 py-2 text-xs font-medium text-fg hover:border-line-strong hover:bg-elevated"
            >
              <Code2 className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
              Source
            </a>
          )}
        </div>

        {project.metrics.length > 0 && (
          <dl className="grid grid-cols-2 gap-3 pt-2 sm:grid-cols-3">
            {project.metrics.map((metric) => (
              <div
                key={metric.label}
                className="rounded-xl border border-line bg-card p-3.5"
              >
                <dt className="eyebrow">{metric.label}</dt>
                <dd className="mt-1 font-mono text-lg font-medium text-fg tabular-nums">
                  {metric.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        <div className="relative aspect-[16/9] overflow-hidden rounded-xl bg-tint outline -outline-offset-1 outline-black/10 dark:outline-white/10">
          <Image
            src={project.image}
            alt={`${project.title} architecture and interface preview`}
            fill
            sizes="(max-width: 768px) 100vw, 760px"
            className="object-cover"
            priority
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {project.stack.map((tech) => (
            <span
              key={tech}
              className="rounded-md border border-line bg-tint px-2.5 py-1 font-mono text-[11px] text-subtle"
            >
              {tech}
            </span>
          ))}
        </div>
      </header>

      <div className="mt-10 border-t border-line pt-10">
        <MDXRemote source={project.content} components={mdxComponents} />
      </div>
    </article>
  );
}
