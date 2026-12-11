import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { ChessSection } from "@/components/ChessSection";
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

        {/* Experience */}
        <Reveal>
          <section id="work" className="scroll-mt-16 py-12 sm:py-16">
            <p className="eyebrow mb-2">Experience</p>
            <h2 className="mb-8 text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
              Open source contributions
            </h2>

            <ol className="space-y-8">
              {PORTFOLIO.contributions.map((item) => (
                <ExperienceRow key={item.company} item={item} />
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

            <dl className="divide-y divide-line border-y border-line">
              <div className="grid grid-cols-1 gap-1.5 py-3.5 sm:grid-cols-[120px_1fr] sm:items-baseline sm:gap-6 sm:py-4">
                <dt className="font-mono text-xs uppercase tracking-[0.06em] text-subtle">
                  Systems
                </dt>
                <dd className="text-[14.5px] leading-[1.6] text-muted">
                  <span className="font-medium text-fg">Go</span> for concurrent
                  services, network protocols, and backend systems built from
                  scratch.
                </dd>
              </div>

              <div className="grid grid-cols-1 gap-1.5 py-3.5 sm:grid-cols-[120px_1fr] sm:items-baseline sm:gap-6 sm:py-4">
                <dt className="font-mono text-xs uppercase tracking-[0.06em] text-subtle">
                  Web
                </dt>
                <dd className="text-[14.5px] leading-[1.6] text-muted">
                  <span className="font-medium text-fg">TypeScript</span>,{" "}
                  <span className="font-medium text-fg">React</span>, and{" "}
                  <span className="font-medium text-fg">Next.js</span> for
                  building functional, thoughtful web interfaces.
                </dd>
              </div>

              <div className="grid grid-cols-1 gap-1.5 py-3.5 sm:grid-cols-[120px_1fr] sm:items-baseline sm:gap-6 sm:py-4">
                <dt className="font-mono text-xs uppercase tracking-[0.06em] text-subtle">
                  Data
                </dt>
                <dd className="text-[14.5px] leading-[1.6] text-muted">
                  <span className="font-medium text-fg">PostgreSQL</span> and{" "}
                  <span className="font-medium text-fg">SQLite</span> for
                  everything from transactional workflows to local persistence.
                </dd>
              </div>

              <div className="grid grid-cols-1 gap-1.5 py-3.5 sm:grid-cols-[120px_1fr] sm:items-baseline sm:gap-6 sm:py-4">
                <dt className="font-mono text-xs uppercase tracking-[0.06em] text-subtle">
                  Tools
                </dt>
                <dd className="text-[14.5px] leading-[1.6] text-muted">
                  <span className="font-medium text-fg">Linux</span>,{" "}
                  <span className="font-medium text-fg">Git</span>, and{" "}
                  <span className="font-medium text-fg">Docker</span> are part
                  of my everyday development workflow.
                </dd>
              </div>
            </dl>
          </section>
        </Reveal>

        {/* GitHub Activity */}
        <Reveal delayMs={40}>
          <GitHubActivity
            username={PORTFOLIO.githubUsername}
            profileUrl={`https://github.com/${PORTFOLIO.githubUsername}`}
          />
        </Reveal>

        {/* Daily Chess Puzzle */}
        <Reveal delayMs={40}>
          <ChessSection />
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
