"use client";

import { ArrowUpRight, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PORTFOLIO } from "@/data/portfolio";
import { CopyIconSwap } from "./CopyIconSwap";
import { useToast } from "./ToastContext";

type Tab = "whoami" | "focus" | "stack";

const TABS: { id: Tab; label: string }[] = [
  { id: "whoami", label: "whoami" },
  { id: "focus", label: "focus" },
  { id: "stack", label: "stack" },
];

export function CommandDeckHero() {
  const router = useRouter();
  const { showToast } = useToast();
  const [tab, setTab] = useState<Tab>("whoami");
  const [copied, setCopied] = useState(false);

  const copyEmail = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(PORTFOLIO.email);
      setCopied(true);
      showToast("Email copied to clipboard");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      window.location.href = `mailto:${PORTFOLIO.email}`;
    }
  }, [showToast]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const key = e.key.toLowerCase();
      if (key === "c") {
        copyEmail();
      } else if (key === "r") {
        router.push("/resume");
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [copyEmail, router]);

  return (
    <section id="top" className="pb-16 pt-24 sm:pb-20 sm:pt-32">
      <div className="space-y-7">
        <div className="reveal reveal-1 flex items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-xl border border-line bg-tint font-mono text-sm font-semibold text-fg">
            {PORTFOLIO.monogram}
          </div>
          <div>
            <h1 className="text-[20px] font-medium tracking-[-0.025em] text-fg">
              {PORTFOLIO.name}
            </h1>
            <p className="text-[14px] text-subtle">{PORTFOLIO.role}</p>
          </div>
        </div>

        <p className="reveal reveal-2 max-w-[620px] text-[26px] font-medium leading-[1.15] tracking-[-0.03em] text-fg sm:text-[34px] sm:leading-[1.12]">
          {PORTFOLIO.headlineLead}{" "}
          <span className="text-subtle">{PORTFOLIO.headlineRest}</span>
        </p>

        <div className="reveal reveal-3 overflow-hidden rounded-xl border border-line bg-card shadow-[var(--shadow)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-tint/40 px-4 py-2.5">
            <div
              role="tablist"
              aria-label="Intro details"
              className="flex items-center gap-1"
            >
              {TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(t.id)}
                    className={`pressable rounded-md px-2.5 py-1 font-mono text-xs transition-colors ${
                      active
                        ? "bg-fg text-bg"
                        : "text-subtle hover:bg-tint hover:text-fg"
                    }`}
                  >
                    $ {t.label}
                  </button>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-subtle">
              <span className="h-1.5 w-1.5 rounded-full bg-green" />
              {PORTFOLIO.location}
            </span>
          </div>

          <div
            key={tab}
            className="fade-enter min-h-[76px] p-4 text-[14px] leading-[1.7] text-muted"
          >
            {tab === "whoami" && <p>{PORTFOLIO.bio}</p>}
            {tab === "focus" && (
              <p>
                Sub-100ms perceived latency, accessible UI primitives, and
                high-throughput data pipelines that stay calm under load.
              </p>
            )}
            {tab === "stack" && (
              <div className="flex flex-wrap gap-1.5">
                {[
                  "TypeScript",
                  "Next.js",
                  "React 19",
                  "ClickHouse",
                  "PostgreSQL",
                  "Rust",
                ].map((tech) => (
                  <span key={tech} className="skill-pill">
                    {tech}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-tint/25 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyEmail}
                aria-label="Copy email address (shortcut C)"
                className="pressable group inline-flex min-h-8 items-center gap-2 rounded-lg border border-line bg-tint px-3 py-1 font-mono text-xs text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <CopyIconSwap copied={copied} />
                <span>{copied ? "Copied" : PORTFOLIO.email}</span>
              </button>

              <Link
                href="/resume"
                aria-label="View résumé (shortcut R)"
                className="pressable inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Résumé</span>
              </Link>
            </div>

            <div className="flex items-center gap-3 font-mono text-xs text-subtle">
              {PORTFOLIO.socials.slice(0, 2).map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noreferrer"
                  className="link inline-flex items-center gap-0.5 hover:text-fg"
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
