import { FileText } from "lucide-react";
import Link from "next/link";
import { PORTFOLIO } from "@/data/portfolio";
import { ThemeToggle } from "./ThemeToggle";

export function Footer() {
  return (
    <footer className="no-print mx-auto mt-16 max-w-[760px] px-5 pb-24 sm:mt-20 sm:px-8 lg:pb-14">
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
              className="pressable inline-flex min-h-11 items-center rounded-[9px] border border-line bg-tint px-3 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
            >
              {social.label}
            </a>
          ))}

          <Link
            href="/resume"
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-[9px] border border-line bg-tint px-3 py-1.5 text-xs font-medium text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-9"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Résumé</span>
          </Link>

          <span aria-hidden="true" className="mx-1 h-5 w-[1px] bg-line" />

          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
