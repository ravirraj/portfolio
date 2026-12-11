"use client";

import { ArrowUpRight, FileText } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { PORTFOLIO } from "@/data/portfolio";
import { useCopyEmail } from "@/hooks/useCopyEmail";
import { CopyIconSwap } from "./CopyIconSwap";

type Tab = "overview" | "focus";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "focus", label: "Focus" },
];

export function CommandDeckHero() {
  const baseId = useId();
  const [tab, setTab] = useState<Tab>("overview");
  const { copied, copyEmail } = useCopyEmail();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleTabKeyDown(e: React.KeyboardEvent, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next =
      e.key === "ArrowRight"
        ? (index + 1) % TABS.length
        : (index - 1 + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  return (
    <section id="top" className="pb-16 pt-24 sm:pb-20 sm:pt-32">
      <div className="space-y-7">
        <div className="reveal reveal-1 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="flex size-12 items-center justify-center rounded-xl border border-line bg-tint font-mono text-sm font-semibold text-fg">
              {PORTFOLIO.monogram}
            </div>
            <div>
              <p className="text-[18px] font-medium tracking-[-0.02em] text-fg">
                {PORTFOLIO.name}
              </p>
              <p className="text-[14px] text-subtle">{PORTFOLIO.role}</p>
            </div>
          </div>

          {PORTFOLIO.availability.active && (
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-card px-3 py-1 font-mono text-[11px] text-muted">
              <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green opacity-60 motion-reduce:animate-none" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-green" />
              </span>
              {PORTFOLIO.availability.label}
            </div>
          )}
        </div>

        <h1 className="reveal reveal-2 max-w-[620px] text-[28px] font-medium leading-[1.14] tracking-[-0.03em] text-fg sm:text-[36px] sm:leading-[1.12]">
          {PORTFOLIO.headlineLead}{" "}
          <span className="text-subtle">{PORTFOLIO.headlineRest}</span>
        </h1>

        <div className="reveal reveal-3 overflow-hidden rounded-xl border border-line bg-card shadow-[var(--shadow)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-tint/40 px-4 py-2.5">
            <div
              role="tablist"
              aria-label="Intro details"
              className="flex flex-wrap items-center gap-1"
            >
              {TABS.map((t, index) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    id={`${baseId}-tab-${t.id}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-controls={`${baseId}-panel-${t.id}`}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setTab(t.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    className={`pressable min-h-11 rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9 ${
                      active
                        ? "bg-fg text-bg"
                        : "text-subtle hover:bg-tint hover:text-fg"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <span className="font-mono text-[11px] text-subtle">
              {PORTFOLIO.location}
            </span>
          </div>

          <div
            key={tab}
            id={`${baseId}-panel-${tab}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${tab}`}
            className="fade-enter min-h-[76px] p-4 text-[14px] leading-[1.7] text-muted"
          >
            {tab === "overview" && <p>{PORTFOLIO.bio}</p>}
            {tab === "focus" && (
              <p>
                Concurrent Go backends (TCP, WebSockets, audio DSP) paired with
                accessible TypeScript, Next.js, and PostgreSQL web apps.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-tint/25 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyEmail}
                aria-label="Copy email address"
                className="pressable group inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
              >
                <CopyIconSwap copied={copied} />
                <span>{PORTFOLIO.email}</span>
              </button>

              <Link
                href="/resume"
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Résumé</span>
              </Link>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs text-subtle">
              {PORTFOLIO.socials.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  className="link inline-flex min-h-11 items-center gap-0.5 rounded-sm hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
                >
                  {s.label}
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
