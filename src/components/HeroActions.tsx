"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PORTFOLIO } from "@/data/portfolio";
import { CopyIconSwap } from "./CopyIconSwap";
import { useToast } from "./ToastContext";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

function LinkedInIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77Z" />
    </svg>
  );
}

const TOOLTIP_CLASS =
  "pointer-events-none absolute -top-9 left-1/2 hidden -translate-x-1/2 translate-y-1 scale-95 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] font-medium text-fg opacity-0 shadow-[var(--shadow-lg)] transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] sm:flex sm:group-hover:translate-y-0 sm:group-hover:scale-100 sm:group-hover:opacity-100";

const BUTTON_CLASS =
  "pressable group relative inline-flex min-h-10 items-center justify-center gap-2 rounded-[9px] border border-line bg-tint px-3 py-1.5 text-xs font-medium text-fg hover:-translate-y-0.5 hover:border-line-strong hover:bg-elevated sm:size-9 sm:min-h-0 sm:p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function HeroActions() {
  const router = useRouter();
  const { showToast } = useToast();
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

  const github = PORTFOLIO.socials.find((s) => s.label === "GitHub")?.href;
  const linkedin = PORTFOLIO.socials.find((s) => s.label === "LinkedIn")?.href;

  return (
    <div className="reveal reveal-4 grid max-w-[400px] grid-cols-2 gap-2.5 sm:flex sm:max-w-none sm:items-center sm:gap-2">
      <button
        type="button"
        onClick={copyEmail}
        aria-label="Copy email address (shortcut C)"
        className={BUTTON_CLASS}
      >
        <CopyIconSwap copied={copied} className="h-4 w-4" />
        <span className="sm:hidden">{copied ? "Copied" : "Copy email"}</span>
        <span className={TOOLTIP_CLASS}>
          Copy email
          <kbd className="rounded border border-line bg-tint px-1 font-mono text-[10px] text-subtle">
            C
          </kbd>
        </span>
      </button>

      <Link
        href="/resume"
        aria-label="View résumé (shortcut R)"
        className={BUTTON_CLASS}
      >
        <FileText
          className="h-4 w-4 text-subtle transition-colors duration-200 group-hover:text-fg"
          aria-hidden="true"
        />
        <span className="sm:hidden">Résumé</span>
        <span className={TOOLTIP_CLASS}>
          Résumé
          <kbd className="rounded border border-line bg-tint px-1 font-mono text-[10px] text-subtle">
            R
          </kbd>
        </span>
      </Link>

      {github && (
        <a
          href={github}
          target="_blank"
          rel="noreferrer"
          aria-label="GitHub"
          className={BUTTON_CLASS}
        >
          <GitHubIcon className="h-4 w-4 text-subtle transition-colors duration-200 group-hover:text-fg" />
          <span className="sm:hidden">GitHub</span>
          <span className={TOOLTIP_CLASS}>GitHub</span>
        </a>
      )}

      {linkedin && (
        <a
          href={linkedin}
          target="_blank"
          rel="noreferrer"
          aria-label="LinkedIn"
          className={BUTTON_CLASS}
        >
          <LinkedInIcon className="h-4 w-4 text-subtle transition-colors duration-200 group-hover:text-fg" />
          <span className="sm:hidden">LinkedIn</span>
          <span className={TOOLTIP_CLASS}>LinkedIn</span>
        </a>
      )}
    </div>
  );
}
