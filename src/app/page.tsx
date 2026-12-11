import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { CommandDeckHero } from "@/components/CommandDeckHero";
import { ContactSection } from "@/components/ContactSection";
import { ExperienceRow } from "@/components/ExperienceItem";
import { GitHubActivity } from "@/components/GitHubActivity";
import { ProjectsFilterGrid } from "@/components/ProjectsFilterGrid";
import { Reveal } from "@/components/Reveal";
import { ScrollProgressRail } from "@/components/ScrollProgressRail";
import { PORTFOLIO } from "@/data/portfolio";
import { getAllProjects } from "@/lib/projects";

export default function HomePage() {
  const projects = getAllProjects();

  return (
    <>
      <div className="mx-auto max-w-[760px] px-5 sm:px-8">
        <CommandDeckHero />

        {/* Open Source Contributions */}
        <Reveal>
          <section id="work" className="scroll-mt-16 py-12 sm:py-16">
            <p className="eyebrow mb-2">Open Source</p>
            <h2 className="mb-10 text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
              Contributions &amp; merged PRs
            </h2>

            <ol className="space-y-12">
              {PORTFOLIO.contributions.map((item, index) => (
                <ExperienceRow
                  key={`${item.company}-${item.period}`}
                  item={item}
                  defaultExpanded={index === 0}
                />
              ))}
            </ol>
          </section>
        </Reveal>

        {/* Projects */}
        <Reveal delayMs={40}>
          <section id="projects" className="scroll-mt-16 py-12 sm:py-16">
            <div className="mb-8 flex items-end justify-between gap-4">
              <div>
                <p className="eyebrow mb-2">Projects</p>
                <h2 className="text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
                  Things I&apos;ve built
                </h2>
              </div>
              <Link
                href="/projects"
                className="link inline-flex min-h-11 items-center gap-1 rounded-sm text-xs font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
              >
                All projects
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            </div>

            <ProjectsFilterGrid projects={projects} />
          </section>
        </Reveal>

        {/* Stack */}
        <Reveal delayMs={40}>
          <section id="stack" className="scroll-mt-16 py-12 sm:py-16">
            <p className="eyebrow mb-2">Stack</p>
            <h2 className="mb-8 text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
              What I work with
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              {PORTFOLIO.stack.map((group) => (
                <div
                  key={group.label}
                  className="rounded-xl border border-line bg-card p-4 shadow-[var(--shadow)]"
                >
                  <h3 className="eyebrow mb-3">{group.label}</h3>
                  <ul className="flex flex-wrap gap-1.5">
                    {group.items.map((tech) => (
                      <li
                        key={tech}
                        className="rounded-md border border-line bg-tint px-2.5 py-1 font-mono text-xs text-muted"
                      >
                        {tech}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </Reveal>

        {/* GitHub Activity */}
        <Reveal delayMs={40}>
          <GitHubActivity
            username={PORTFOLIO.githubUsername}
            profileUrl={`https://github.com/${PORTFOLIO.githubUsername}`}
          />
        </Reveal>

        {/* Education & Leadership */}
        <Reveal delayMs={40}>
          <section
            id="education"
            className="scroll-mt-16 space-y-6 py-12 sm:py-16"
          >
            <p className="eyebrow">Education &amp; Leadership</p>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div
                  className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line bg-tint font-mono text-[11px] font-semibold text-fg"
                  aria-hidden="true"
                >
                  {PORTFOLIO.education.monogram}
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15.5px] font-medium tracking-[-0.01em] text-fg">
                    {PORTFOLIO.education.school}
                  </h3>
                  <p className="text-[13.5px] text-muted">
                    {PORTFOLIO.education.degree}
                    <span className="text-subtle">
                      {" "}
                      · {PORTFOLIO.education.location}
                    </span>
                  </p>
                </div>
              </div>

              <span className="shrink-0 font-mono text-xs text-subtle tabular-nums">
                {PORTFOLIO.education.period}
              </span>
            </div>

            <div className="rounded-xl border border-line bg-card p-4 text-sm">
              <span className="font-medium text-fg">
                {PORTFOLIO.leadership.title}
              </span>
              <span className="text-muted">
                {" "}
                — {PORTFOLIO.leadership.detail}
              </span>
            </div>
          </section>
        </Reveal>

        {/* Contact */}
        <Reveal delayMs={40}>
          <ContactSection />
        </Reveal>
      </div>

      <ScrollProgressRail />
    </>
  );
}
