import { FileText } from "lucide-react";
import Link from "next/link";
import { PORTFOLIO } from "@/data/portfolio";
import { ThemeToggle } from "./ThemeToggle";

export function Footer() {
  return (
    <footer className="no-print mx-auto mt-16 max-w-[760px] px-5 pb-14 sm:mt-20 sm:px-8">
      <div className="flex flex-col justify-between gap-6 border-t border-line pt-8 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <p className="text-sm font-medium text-fg">{PORTFOLIO.name}</p>
          <p className="font-mono text-xs text-subtle tabular-nums">
            {PORTFOLIO.location} · © 2026
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PORTFOLIO.socials.map((social) => (
            <a
              key={social.label}
              href={social.href}
              target="_blank"
              rel="noreferrer"
              className="pressable inline-flex min-h-9 items-center rounded-[9px] border border-line bg-tint px-3 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-fg"
            >
              {social.label}
            </a>
          ))}

          <Link
            href="/resume"
            aria-label="Résumé"
            className="pressable inline-flex size-9 items-center justify-center rounded-[9px] border border-line bg-tint text-subtle hover:-translate-y-0.5 hover:border-line-strong hover:text-fg"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
          </Link>

          <span
            aria-hidden="true"
            className="mx-1 h-5 w-[1px] bg-line"
          />

          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
