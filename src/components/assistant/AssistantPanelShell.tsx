"use client";

import { ArrowUp, MessageSquare, RotateCcw, X } from "lucide-react";
import { useEffect } from "react";

export interface AssistantPanelShellProps {
  open: boolean;
  error: string | null;
  onRetryLoad: () => void;
  onClose: () => void;
}

/**
 * Lightweight synchronous shell shown immediately on launcher click while
 * the full AssistantPanel chunk is still downloading/parsing. Matches the
 * exact layout, header, dimensions, and composer geometry of AssistantPanel
 * so transitioning to the interactive panel causes zero layout shift.
 */
export function AssistantPanelShell({
  open,
  error,
  onRetryLoad,
  onClose,
}: AssistantPanelShellProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <div
      data-lenis-prevent
      role="dialog"
      aria-label="AI portfolio assistant"
      aria-hidden={!open}
      className={[
        "no-print fixed z-50 flex flex-col border border-line bg-card text-fg shadow-[var(--shadow-lg)]",
        "inset-2 h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] rounded-xl",
        "sm:inset-auto sm:bottom-[92px] sm:right-6 sm:h-[min(640px,80dvh,calc(100dvh-7.5rem))] sm:w-[min(480px,calc(100vw-3rem))]",
        open
          ? "pointer-events-auto translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0",
      ].join(" ")}
    >
      <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] sm:px-5 sm:pt-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-tint text-fg">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-[13.5px] font-medium leading-tight text-fg">
              Ask about my work.
            </h2>
            <p className="font-mono text-[11px] text-subtle">
              AI portfolio assistant.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assistant"
            title="Close assistant"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-tint hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="relative min-h-0 flex-1 px-4 py-4 sm:px-5 sm:py-5">
        {error ? (
          <div className="flex flex-col items-start gap-3 py-2">
            <p className="text-[13.5px] leading-relaxed text-muted">{error}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-[12px] text-fg transition-colors hover:border-line-strong hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3 py-2" aria-live="polite">
            <p className="text-[14px] leading-[1.65] text-muted">
              Curious about my projects, open-source contributions, or technical
              experience? Ask away.
            </p>
            <p className="font-mono text-[11.5px] text-subtle">
              Preparing assistant interface…
            </p>
          </div>
        )}
      </div>

      <footer className="shrink-0 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
        <div className="flex items-end gap-2 rounded-lg border border-line bg-bg px-3 py-2 opacity-75">
          <textarea
            rows={1}
            disabled
            value=""
            readOnly
            placeholder="Ask anything about my work..."
            aria-label="Ask anything about my work"
            className="max-h-28 min-h-[22px] flex-1 resize-none bg-transparent text-[14px] leading-snug text-fg placeholder:text-subtle focus:outline-none"
          />
          <button
            type="button"
            disabled
            aria-label="Send message"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-fg text-bg opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5">
          <p className="text-[10.5px] leading-tight text-subtle">
            AI-generated answers based on public portfolio information. Messages
            may be processed by hosted AI providers — avoid sensitive info.
          </p>
        </div>
      </footer>
    </div>
  );
}
