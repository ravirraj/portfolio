import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PrintResumeButton } from "@/components/PrintResumeButton";
import { PORTFOLIO } from "@/data/portfolio";

export const metadata: Metadata = {
  title: "Résumé",
  description: `Engineering résumé for ${PORTFOLIO.name} — ${PORTFOLIO.role}.`,
};

export default function ResumePage() {
  return (
    <div className="mx-auto max-w-[760px] px-5 pt-20 pb-16 sm:px-8 sm:pt-28">
      <div className="no-print mb-10 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="link inline-flex items-center gap-1.5 rounded-sm text-xs font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back home
        </Link>
        <PrintResumeButton />
      </div>

      <div className="rounded-2xl border border-line bg-card p-6 sm:p-10 print:border-0 print:p-0">
        <header className="border-b border-line pb-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <h1 className="text-2xl font-medium tracking-[-0.025em] text-fg sm:text-3xl">
                {PORTFOLIO.name}
              </h1>
              <p className="mt-1 text-sm text-muted">{PORTFOLIO.role}</p>
            </div>
            <div className="space-y-1 font-mono text-xs text-subtle sm:text-end">
              <p>{PORTFOLIO.email}</p>
              <p>{PORTFOLIO.location}</p>
            </div>
          </div>
        </header>

        <section className="mt-6 space-y-6">
          <h2 className="eyebrow">Open Source Contributions</h2>
          <div className="space-y-6">
            {PORTFOLIO.contributions.map((item) => (
              <div
                key={`${item.company}-${item.period}`}
                className="space-y-2"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-medium text-fg">
                    {item.company} ·{" "}
                    <span className="text-muted">{item.role}</span>
                  </h3>
                  <span className="font-mono text-xs text-subtle tabular-nums">
                    {item.period}
                  </span>
                </div>
                <ul className="list-disc space-y-1.5 ps-4 text-sm leading-relaxed text-muted marker:text-subtle">
                  {item.prs.map((pr) => (
                    <li key={pr.number}>
                      <span className="font-mono text-xs text-fg">
                        #{pr.number}
                      </span>{" "}
                      — {pr.description}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-8 space-y-4 border-t border-line pt-6">
          <h2 className="eyebrow">Technical Skills</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {PORTFOLIO.stack.map((group) => (
              <div key={group.label} className="text-sm">
                <span className="font-medium text-fg">{group.label}: </span>
                <span className="text-muted">{group.items.join(", ")}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-8 space-y-4 border-t border-line pt-6">
          <h2 className="eyebrow">Education &amp; Leadership</h2>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-fg">
                {PORTFOLIO.education.school}
              </p>
              <p className="text-sm text-muted">
                {PORTFOLIO.education.degree}
              </p>
            </div>
            <span className="font-mono text-xs text-subtle tabular-nums">
              {PORTFOLIO.education.period}
            </span>
          </div>
          <p className="text-sm text-muted">
            <span className="font-medium text-fg">
              {PORTFOLIO.leadership.title}:
            </span>{" "}
            {PORTFOLIO.leadership.detail}
          </p>
        </section>
      </div>
    </div>
  );
}
