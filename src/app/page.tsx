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
      <ScrollProgressRail />

      <div className="mx-auto max-w-[760px] px-5 sm:px-8">
        <CommandDeckHero />

        {/* Experience */}
        <Reveal>
          <section id="work" className="scroll-mt-16 py-12 sm:py-16">
            <p className="eyebrow mb-2">Experience</p>
            <h2 className="mb-10 text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
              Where I&apos;ve worked
            </h2>

            <ol className="space-y-12">
              {PORTFOLIO.experience.map((item) => (
                <ExperienceRow
                  key={`${item.company}-${item.period}`}
                  item={item}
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
                className="link inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-fg"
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

            <div className="max-w-[640px] space-y-4 text-[15px] leading-[1.75] text-muted">
              <p>
                On the frontend I reach for{" "}
                <span className="font-medium text-fg">TypeScript</span>,{" "}
                <span className="font-medium text-fg">React</span>, and{" "}
                <span className="font-medium text-fg">Next.js</span> paired with{" "}
                <span className="font-medium text-fg">Tailwind CSS</span>
                —focusing on compositor-only transitions, predictable focus
                management, and zero layout shift.
              </p>
              <p>
                On the backend and data layer I build with{" "}
                <span className="font-medium text-fg">Node.js</span>,{" "}
                <span className="font-medium text-fg">PostgreSQL</span>,{" "}
                <span className="font-medium text-fg">Redis</span>, and{" "}
                <span className="font-medium text-fg">ClickHouse</span> for
                low-latency analytical queries and real-time{" "}
                <span className="font-medium text-fg">WebSocket</span> streams.
              </p>
              <p>
                For infrastructure and observability I deploy across{" "}
                <span className="font-medium text-fg">Vercel</span>,{" "}
                <span className="font-medium text-fg">Cloudflare Workers</span>,
                and <span className="font-medium text-fg">Docker</span>,
                instrumented with{" "}
                <span className="font-medium text-fg">OpenTelemetry</span>.
              </p>
            </div>
          </section>
        </Reveal>

        {/* GitHub Activity */}
        <Reveal delayMs={40}>
          <GitHubActivity
            username={PORTFOLIO.githubUsername}
            profileUrl={
              PORTFOLIO.socials.find((s) => s.label === "GitHub")?.href ??
              `https://github.com/${PORTFOLIO.githubUsername}`
            }
          />
        </Reveal>

        {/* Education */}
        <Reveal delayMs={40}>
          <section id="education" className="scroll-mt-16 py-12 sm:py-16">
            <p className="eyebrow mb-6">Education</p>
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div
                  className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-line bg-tint font-mono text-xs font-semibold text-fg"
                  aria-hidden="true"
                >
                  {PORTFOLIO.education.monogram}
                </div>
                <div>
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
          </section>
        </Reveal>

        {/* Contact */}
        <Reveal delayMs={40}>
          <ContactSection />
        </Reveal>
      </div>
    </>
  );
}
