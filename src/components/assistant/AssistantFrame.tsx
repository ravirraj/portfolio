"use client";

import { ArrowUp, MessageSquare, Square, X } from "lucide-react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { MAX_ASSISTANT_MESSAGE_CHARS } from "@/lib/assistant/types";

export interface AssistantFrameProps {
  open: boolean;
  isMobile?: boolean;
  isExpanded?: boolean;
  mobileViewportHeight?: number | null;
  panelRef?: RefObject<HTMLDivElement | null>;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  headerActions?: ReactNode;
  liveStatus?: string;
  draft?: string;
  isStreaming?: boolean;
  composerDisabled?: boolean;
  onDraftChange?: (value: string) => void;
  onComposerKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmit?: () => void;
  onStop?: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function AssistantFrame({
  open,
  isMobile = false,
  isExpanded = false,
  mobileViewportHeight = null,
  panelRef,
  textareaRef,
  headerActions,
  liveStatus = "",
  draft = "",
  isStreaming = false,
  composerDisabled = false,
  onDraftChange,
  onComposerKeyDown,
  onSubmit,
  onStop,
  onClose,
  children,
}: AssistantFrameProps) {
  return (
    <div
      ref={panelRef}
      data-lenis-prevent
      role="dialog"
      aria-modal={isMobile ? "true" : "false"}
      aria-label="AI portfolio assistant"
      aria-hidden={!open}
      style={
        isMobile && open && mobileViewportHeight
          ? {
              height: `${mobileViewportHeight}px`,
              maxHeight: `${mobileViewportHeight}px`,
            }
          : undefined
      }
      className={[
        "no-print fixed z-50 flex flex-col border border-line bg-card text-fg shadow-[var(--shadow-lg)]",
        "inset-2 h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] rounded-xl",
        isExpanded
          ? "sm:inset-auto sm:bottom-[92px] sm:right-6 sm:h-[min(85dvh,calc(100dvh-7.5rem))] sm:w-[min(720px,calc(100vw-3rem))]"
          : "sm:inset-auto sm:bottom-[92px] sm:right-6 sm:h-[min(640px,80dvh,calc(100dvh-7.5rem))] sm:w-[min(480px,calc(100vw-3rem))]",
        "sm:hover:border-line-strong",
        "transition-[opacity,transform,width,height,border-color] duration-200 ease-[var(--ease-out-expo)] motion-reduce:transition-none",
        open
          ? "pointer-events-auto translate-y-0 opacity-100"
          : "pointer-events-none translate-y-2 opacity-0",
      ].join(" ")}
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </div>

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
          {headerActions}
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

      <div className="relative min-h-0 flex-1">{children}</div>

      <footer className="shrink-0 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
        <div
          className={[
            "flex items-end gap-2 rounded-lg border border-line bg-bg px-3 py-2 focus-within:border-line-strong",
            composerDisabled ? "opacity-75" : "",
          ].join(" ")}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            disabled={composerDisabled}
            readOnly={composerDisabled}
            value={draft}
            maxLength={MAX_ASSISTANT_MESSAGE_CHARS}
            onChange={(e) => onDraftChange?.(e.target.value)}
            onKeyDown={onComposerKeyDown}
            placeholder="Ask anything about my work..."
            aria-label="Ask anything about my work"
            className="max-h-28 min-h-[22px] flex-1 resize-none bg-transparent text-[14px] leading-snug text-fg placeholder:text-subtle focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generation"
              title="Stop generation"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-fg text-bg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onSubmit}
              disabled={composerDisabled || !draft.trim()}
              aria-label="Send message"
              title="Send message"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-fg text-bg transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-30"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5">
          <p className="text-[10.5px] leading-tight text-subtle">
            AI-generated answers based on public portfolio information. Messages
            may be processed by hosted AI providers — avoid sensitive info.
          </p>
          {!composerDisabled && draft.length > 800 && (
            <span className="shrink-0 font-mono text-[10px] text-subtle">
              {draft.length}/{MAX_ASSISTANT_MESSAGE_CHARS}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
