"use client";

import { Printer } from "lucide-react";

export function PrintResumeButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print pressable inline-flex items-center gap-2 rounded-[9px] border border-line bg-tint px-3.5 py-2 text-xs font-medium text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <Printer className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
      Print / Save PDF
    </button>
  );
}
