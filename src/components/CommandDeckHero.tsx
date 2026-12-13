"use client";

import { ArrowUpRight, Terminal } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ToastContext";
import { PORTFOLIO } from "@/data/portfolio";
import { useCopyEmail } from "@/hooks/useCopyEmail";
import { CopyIconSwap } from "./CopyIconSwap";
import { ThorfinnMascot } from "./ThorfinnMascot";

export function CommandDeckHero() {
  const { copied, copyEmail } = useCopyEmail();
  const { showToast } = useToast();
  const [sshCopied, setSshCopied] = useState(false);
  const sshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (sshTimerRef.current) clearTimeout(sshTimerRef.current);
    };
  }, []);

  async function copySshCommand() {
    try {
      await navigator.clipboard.writeText(PORTFOLIO.sshCommand);
      setSshCopied(true);
      showToast("SSH command copied to clipboard");
      if (sshTimerRef.current) clearTimeout(sshTimerRef.current);
      sshTimerRef.current = setTimeout(() => setSshCopied(false), 1800);
    } catch {
      showToast("Could not copy SSH command");
    }
  }

  return (
    <section id="top" className="pb-14 pt-20 sm:pb-16 sm:pt-28">
      <div className="space-y-6">
        <div className="reveal reveal-1 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ThorfinnMascot />
            <div>
              <p className="text-[18px] font-medium tracking-[-0.02em] text-fg">
                {PORTFOLIO.name}
              </p>
              <p className="text-[14px] text-subtle">
                Software developer · Pune, India
              </p>
            </div>
          </div>

          {PORTFOLIO.availability.active && (
            <p className="inline-flex items-center gap-2 font-mono text-[11.5px] text-subtle">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-green"
                aria-hidden="true"
              />
              <span>{PORTFOLIO.availability.label}</span>
            </p>
          )}
        </div>

        <h1 className="reveal reveal-2 max-w-[620px] text-[28px] font-medium leading-[1.14] tracking-[-0.03em] text-fg sm:text-[36px] sm:leading-[1.12]">
          <span className="block">I like understanding how things work.</span>
          <span className="block text-subtle">So I build them myself.</span>
        </h1>

        <p className="reveal reveal-3 max-w-[540px] text-[15.5px] leading-[1.65] text-muted">
          Building backend systems, developer tools, and software from scratch.
        </p>

        <nav
          aria-label="Primary links"
          className="reveal reveal-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 font-mono text-[13px] text-muted sm:gap-x-3"
        >
          <Link
            href="/resume"
            className="link inline-flex min-h-11 items-center rounded-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
          >
            Résumé
          </Link>

          {PORTFOLIO.socials.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-2.5 sm:gap-3">
              <span aria-hidden="true" className="text-subtle">
                ·
              </span>
              <a
                href={s.href}
                target="_blank"
                rel="noreferrer"
                className="link inline-flex min-h-11 items-center gap-0.5 rounded-sm hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
              >
                {s.label}
                <ArrowUpRight
                  className="h-3.5 w-3.5 text-subtle"
                  aria-hidden="true"
                />
              </a>
            </span>
          ))}

          <span className="inline-flex items-center gap-2.5 sm:gap-3">
            <span aria-hidden="true" className="text-subtle">
              ·
            </span>

            <button
              type="button"
              onClick={copyEmail}
              aria-label={`Copy email address (${PORTFOLIO.email})`}
              className="link inline-flex min-h-11 items-center gap-1.5 rounded-sm hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
            >
              <span>Email</span>
              <CopyIconSwap copied={copied} />
            </button>
          </span>
        </nav>

        <div className="reveal reveal-4 flex flex-col items-start gap-2 pt-1">
          <p className="text-[12.5px] text-subtle">Prefer the terminal?</p>
          <div className="inline-flex max-w-full items-center gap-2.5 rounded-[9px] border border-line bg-tint/60 px-3 py-1.5 font-mono text-[12.5px] text-fg sm:text-[13px]">
            <Terminal
              className="h-3.5 w-3.5 shrink-0 text-subtle"
              aria-hidden="true"
            />
            <code className="min-w-0 select-all overflow-x-auto whitespace-nowrap text-fg">
              {PORTFOLIO.sshCommand}
            </code>
            <button
              type="button"
              onClick={copySshCommand}
              title={sshCopied ? "Copied" : "Copy SSH command"}
              aria-label={
                sshCopied
                  ? "Copied SSH command"
                  : `Copy SSH command (${PORTFOLIO.sshCommand})`
              }
              className="group inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:border-line hover:bg-card hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-7 sm:min-w-7"
            >
              <CopyIconSwap copied={sshCopied} className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
