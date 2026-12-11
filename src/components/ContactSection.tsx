"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { PORTFOLIO } from "@/data/portfolio";
import { useCopyEmail } from "@/hooks/useCopyEmail";
import { CopyIconSwap } from "./CopyIconSwap";

export function ContactSection() {
  const { copied: copiedEmail, copyEmail } = useCopyEmail();

  return (
    <section id="contact" className="scroll-mt-16 pt-16 sm:pt-24">
      <p className="eyebrow mb-4">Contact</p>
      <h2 className="max-w-[540px] text-[28px] font-medium leading-[1.12] tracking-[-0.03em] text-fg sm:text-[34px]">
        Have a role or a project in mind?{" "}
        <span className="text-subtle">Let&apos;s talk.</span>
      </h2>

      <div className="mt-8 flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-line-strong bg-card/50 px-6 py-8 text-center">
        <p className="text-sm text-muted">
          Hey, you scrolled this far — let&apos;s build something together.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href={`mailto:${PORTFOLIO.email}`}
            className="pressable group inline-flex min-h-11 items-center gap-2.5 rounded-full border border-line-strong bg-tint py-1.5 ps-2 pe-4 text-sm font-medium text-fg transition-[border-color,background-color] duration-200 hover:border-fg/35 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-10"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-fg font-mono text-[11px] font-semibold text-bg">
              {PORTFOLIO.monogram}
            </span>
            <span>Get in touch</span>
            <ArrowUpRight
              className="h-3.5 w-3.5 text-subtle transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
              aria-hidden="true"
            />
          </a>

          <button
            type="button"
            onClick={copyEmail}
            aria-label="Copy email address"
            className="pressable group inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-tint px-3.5 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-10"
          >
            <CopyIconSwap copied={copiedEmail} />
            <span>{PORTFOLIO.email}</span>
          </button>

          <Link
            href="/resume"
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-tint py-1.5 ps-3.5 pe-3 text-xs font-medium text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-10"
          >
            <span>Résumé</span>
            <ArrowUpRight className="h-3 w-3 text-subtle" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
