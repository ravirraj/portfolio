"use client";

import {
  ArrowDown,
  ArrowUp,
  Maximize2,
  MessageSquare,
  Minimize2,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  MAX_ASSISTANT_MESSAGE_CHARS,
  type ChatMessage,
} from "@/lib/assistant/types";
import { MarkdownContent } from "./MarkdownContent";
import { SourceChips } from "./SourceChips";

const SUGGESTED_QUESTIONS = [
  "What have you built?",
  "Tell me about your open-source work.",
  "What is your technical stack?",
];

export interface AssistantPanelProps {
  open: boolean;
  messages: ChatMessage[];
  draft: string;
  isStreaming: boolean;
  onDraftChange: (value: string) => void;
  onSend: (text: string) => void;
  onStop: () => void;
  onReset: () => void;
  onRetry: (messageId: string) => void;
  onClose: () => void;
}

export function AssistantPanel({
  open,
  messages,
  draft,
  isStreaming,
  onDraftChange,
  onSend,
  onStop,
  onReset,
  onRetry,
  onClose,
}: AssistantPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollContentRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [mobileViewportHeight, setMobileViewportHeight] = useState<
    number | null
  >(null);
  const stickToBottomRef = useRef(true);
  const pendingScrollRatioRef = useRef<number | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);

  // Track mobile breakpoint for modal semantics and body scroll lock
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!open || !isMobile) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [open, isMobile]);

  // Keep mobile panel sized above the virtual keyboard
  useEffect(() => {
    if (!open || !isMobile || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncHeight = () => {
      const nextHeight = Math.max(280, Math.floor(vv.height - 16));
      setMobileViewportHeight(nextHeight);
    };
    syncHeight();
    vv.addEventListener("resize", syncHeight);
    vv.addEventListener("scroll", syncHeight);
    return () => {
      vv.removeEventListener("resize", syncHeight);
      vv.removeEventListener("scroll", syncHeight);
    };
  }, [open, isMobile]);

  // Focus composer when panel opens
  useEffect(() => {
    if (open) {
      const id = requestAnimationFrame(() => textareaRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [open]);

  // Escape-key handling + mobile focus trap
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && isMobile && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, isMobile, onClose]);

  // Auto-grow textarea up to ~112px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft, open]);

  // Prevent background page scroll when wheeling over stationary chrome or non-overflowing body
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !open) return;

    const onWheel = (e: WheelEvent) => {
      const scrollEl = scrollRef.current;
      if (!scrollEl) return;

      const target = e.target as Node | null;
      const inScrollArea = Boolean(target && scrollEl.contains(target));

      if (!inScrollArea) {
        e.preventDefault();
        return;
      }

      // Allow horizontal scrolling inside wide code blocks or tables
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        return;
      }

      // If conversation does not overflow yet, prevent wheel from scrolling background page
      if (scrollEl.scrollHeight <= scrollEl.clientHeight) {
        e.preventDefault();
      }
    };

    panel.addEventListener("wheel", onWheel, { passive: false });
    return () => panel.removeEventListener("wheel", onWheel);
  }, [open]);

  // Follow new streamed content or preserve scroll position during resize/citations
  const lastContent = messages[messages.length - 1]?.content ?? "";
  const lastSourcesLen = messages[messages.length - 1]?.sources?.length ?? 0;
  useEffect(() => {
    if (!open || !stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, messages.length, lastContent, lastSourcesLen]);

  useEffect(() => {
    const el = scrollRef.current;
    const contentEl = scrollContentRef.current;
    if (!open || !el || typeof ResizeObserver === "undefined") return;

    const ro = new ResizeObserver(() => {
      if (stickToBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      } else if (pendingScrollRatioRef.current !== null) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = pendingScrollRatioRef.current * maxScroll;
      }
    });

    ro.observe(el);
    if (contentEl) ro.observe(contentEl);
    return () => ro.disconnect();
  }, [open, messages.length]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 48;
    stickToBottomRef.current = nearBottom;
    setShowScrollBtn(!nearBottom && messages.length > 0);
  }

  function jumpToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    stickToBottomRef.current = true;
    setShowScrollBtn(false);
  }

  function handleToggleExpand() {
    const el = scrollRef.current;
    if (el && !stickToBottomRef.current) {
      const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
      pendingScrollRatioRef.current = el.scrollTop / maxScroll;
    } else {
      pendingScrollRatioRef.current = null;
    }
    setIsExpanded((prev) => !prev);
    window.setTimeout(() => {
      pendingScrollRatioRef.current = null;
    }, 260);
  }

  function submitCurrentDraft() {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    stickToBottomRef.current = true;
    onSend(trimmed);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCurrentDraft();
    }
  }

  const lastMessage = messages[messages.length - 1];
  const srStatus = isStreaming
    ? "Assistant is generating a response."
    : lastMessage?.role === "assistant" && !lastMessage.error
      ? "Response complete."
      : "";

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
      {/* Screen-reader live region (announces start/finish, not every token) */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {srStatus}
      </div>

      {/* 1. Fixed Header */}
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
            onClick={handleToggleExpand}
            aria-label={isExpanded ? "Collapse assistant" : "Expand assistant"}
            title={isExpanded ? "Collapse assistant" : "Expand assistant"}
            aria-pressed={isExpanded}
            className="hidden h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-tint hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:flex"
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onReset}
            aria-label="Reset conversation"
            title="Reset conversation"
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-tint hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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

      {/* 2. Independently Scrollable Conversation Area */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="h-full overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-5 sm:py-5"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col justify-between gap-4 py-2">
              <div className="space-y-3">
                <p className="text-[14px] leading-[1.65] text-muted">
                  Curious about my projects, open-source contributions, or
                  technical experience? Ask away.
                </p>
                <div className="flex flex-col items-start gap-2">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSend(q)}
                      disabled={isStreaming}
                      className="rounded-lg border border-line bg-bg px-3 py-1.5 text-left text-[13px] text-fg transition-colors hover:border-line-strong hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div ref={scrollContentRef} className="space-y-5">
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-lg bg-tint px-3.5 py-2.5 text-[14px] leading-[1.55] text-fg break-words">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                const isWaitingForFirstToken =
                  isStreaming &&
                  msg.id === lastMessage?.id &&
                  !msg.content &&
                  !msg.error;

                return (
                  <div key={msg.id} className="min-w-0 space-y-2.5 text-left">
                    {isWaitingForFirstToken ? (
                      <div className="flex items-center gap-1.5 py-1 font-mono text-[12px] text-subtle">
                        <span className="inline-block h-1.5 w-1.5 rounded-full bg-subtle animate-pulse motion-reduce:animate-none" />
                        <span>Thinking…</span>
                      </div>
                    ) : msg.content ? (
                      <MarkdownContent
                        content={msg.content}
                        sources={msg.sources}
                      />
                    ) : null}

                    {msg.fallbackUsed && (
                      <p className="font-mono text-[11px] text-subtle">
                        Shown using deterministic portfolio evidence fallback.
                      </p>
                    )}

                    <SourceChips sources={msg.sources} />

                    {(msg.interrupted || msg.error) && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-tint/50 px-3 py-2 text-[12.5px] text-muted">
                        <span>
                          {msg.error ??
                            "Response was interrupted before completion."}
                        </span>
                        {msg.retryable !== false && (
                          <button
                            type="button"
                            onClick={() => onRetry(msg.id)}
                            disabled={isStreaming}
                            className="shrink-0 font-mono text-[11.5px] font-medium text-fg underline underline-offset-2 hover:text-accent disabled:opacity-50"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showScrollBtn && (
          <button
            type="button"
            onClick={jumpToLatest}
            aria-label="Scroll to latest message"
            className="absolute bottom-3 right-3 flex h-7 items-center gap-1 rounded-full border border-line bg-card px-2.5 font-mono text-[11px] text-muted shadow-[var(--shadow)] transition-colors hover:border-line-strong hover:text-fg"
          >
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
            <span>Latest</span>
          </button>
        )}
      </div>

      {/* 3. Fixed Input Composer & Privacy Disclosure Footer */}
      <footer className="shrink-0 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3">
        <div className="flex items-end gap-2 rounded-lg border border-line bg-bg px-3 py-2 focus-within:border-line-strong">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            maxLength={MAX_ASSISTANT_MESSAGE_CHARS}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={handleKeyDown}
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
              onClick={submitCurrentDraft}
              disabled={!draft.trim()}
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
          {draft.length > 800 && (
            <span className="shrink-0 font-mono text-[10px] text-subtle">
              {draft.length}/{MAX_ASSISTANT_MESSAGE_CHARS}
            </span>
          )}
        </div>
      </footer>
    </div>
  );
}
