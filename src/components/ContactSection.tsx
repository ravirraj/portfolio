"use client";

import { ArrowUpRight, Terminal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PORTFOLIO } from "@/data/portfolio";
import { CopyIconSwap } from "./CopyIconSwap";
import { useToast } from "./ToastContext";

export function ContactSection() {
  const { showToast } = useToast();
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const curlCmd = `curl ${PORTFOLIO.siteUrl}`;

  async function copy(text: string, label: string, which: "email" | "curl") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
      if (which === "email") {
        setCopiedEmail(true);
        setTimeout(() => setCopiedEmail(false), 1800);
      } else {
        setCopiedCurl(true);
        setTimeout(() => setCopiedCurl(false), 1800);
      }
    } catch {
      return;
    }
  }

  return (
    <section id="contact" className="scroll-mt-16 pt-16 sm:pt-24">
      <p className="eyebrow mb-4">Contact</p>
      <h2 className="max-w-[540px] text-[32px] font-medium leading-[1.1] tracking-[-0.035em] text-fg sm:text-[44px]">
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
            className="pressable group inline-flex min-h-10 items-center gap-3 rounded-full border border-line-strong bg-tint py-1.5 ps-2 pe-4 text-sm font-medium text-fg transition-[gap,border-color,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:gap-6 hover:border-fg/30 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-fg font-mono text-[11px] font-semibold text-bg">
              {PORTFOLIO.monogram}
            </span>
            <span>Get in touch</span>
          </a>

          <button
            type="button"
            onClick={() =>
              copy(PORTFOLIO.email, "Email copied to clipboard", "email")
            }
            aria-label="Copy email address"
            className="pressable group inline-flex min-h-10 items-center gap-2 rounded-full border border-line bg-tint px-3.5 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <CopyIconSwap copied={copiedEmail} />
            <span>{PORTFOLIO.email}</span>
          </button>

          <Link
            href="/resume"
            className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-tint py-1.5 ps-3.5 pe-3 text-xs font-medium text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>Résumé</span>
            <kbd className="rounded border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-subtle">
              R
            </kbd>
            <ArrowUpRight className="h-3 w-3 text-subtle" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-subtle">
          Prefer the terminal? Copy the site URL:
        </p>
        <button
          type="button"
          onClick={() => copy(curlCmd, "Command copied to clipboard", "curl")}
          className="pressable group inline-flex items-center gap-2.5 rounded-lg border border-line bg-card px-3 py-2 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Terminal className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
          <span>
            <span className="text-subtle">$ </span>
            {curlCmd}
          </span>
          <CopyIconSwap copied={copiedCurl} />
        </button>
      </div>
    </section>
  );
}
