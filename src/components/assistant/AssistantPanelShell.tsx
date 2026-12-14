"use client";

import { RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { AssistantFrame } from "./AssistantFrame";

export interface AssistantPanelShellProps {
  open: boolean;
  error: string | null;
  onRetryLoad: () => void;
  onClose: () => void;
}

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
    <AssistantFrame open={open} composerDisabled onClose={onClose}>
      <div className="px-4 py-4 sm:px-5 sm:py-5">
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
    </AssistantFrame>
  );
}
