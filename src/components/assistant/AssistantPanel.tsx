"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  MessageSquare,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { deduplicateSources } from "@/lib/assistant/markdown";
import {
  MAX_ASSISTANT_MESSAGE_CHARS,
  type ChatMessage,
} from "@/lib/assistant/types";
import { MarkdownContent } from "./MarkdownContent";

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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [stickToBottom, setStickToBottom] = useState(true);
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
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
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

  // Follow new streamed content only when near bottom
  const lastContent = messages[messages.length - 1]?.content ?? "";
  useEffect(() => {
    if (!open || !stickToBottom) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [open, messages.length, lastContent, stickToBottom]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 48;
    setStickToBottom(nearBottom);
    setShowScrollBtn(!nearBottom && messages.length > 0);
  }

  function jumpToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    setStickToBottom(true);
    setShowScrollBtn(false);
  }

  function submitCurrentDraft() {
    const trimmed = draft.trim();
    if (!trimmed || isStreaming) return;
    setStickToBottom(true);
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
      role="dialog"
      aria-modal={isMobile ? "true" : "false"}
      aria-label="AI portfolio assistant"
      aria-hidden={!open}
      className={[
        "no-print fixed z-50 flex flex-col border border-line bg-card text-fg shadow-[var(--shadow-lg)]",
        "inset-0 h-[100dvh] w-full rounded-none",
        "sm:inset-auto sm:bottom-[92px] sm:right-6 sm:h-[min(570px,calc(100dvh-7.5rem))] sm:w-[min(405px,calc(100vw-3rem))] sm:rounded-xl",
        "transition-[opacity,transform] duration-200 ease-[var(--ease-out-expo)] motion-reduce:transition-none",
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
      <header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-3">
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
          className="h-full overflow-y-auto overscroll-contain px-4 py-4"
        >
          {messages.length === 0 ? (
            <div className="flex h-full flex-col justify-between gap-4 py-2">
              <div className="space-y-3">
                <p className="text-[13.5px] leading-relaxed text-muted">
                  Curious about my projects, open-source contributions, or
                  technical experience? Ask away.
                </p>
                <div className="flex flex-col items-start gap-1.5">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSend(q)}
                      disabled={isStreaming}
                      className="rounded-lg border border-line bg-bg px-3 py-1.5 text-left text-[12.5px] text-fg transition-colors hover:border-line-strong hover:bg-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => {
                if (msg.role === "user") {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-lg bg-tint px-3 py-2 text-[13.5px] leading-relaxed text-fg break-words">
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
                  <div key={msg.id} className="space-y-2 text-left">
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

                    {msg.sources && msg.sources.length > 0 && (() => {
                      const { items: displaySources } = deduplicateSources(msg.sources);
                      if (displaySources.length === 0) return null;
                      return (
                        <div className="pt-1.5">
                          <p className="mb-1.5 font-mono text-[10.5px] uppercase tracking-wider text-subtle">
                            Sources
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {displaySources.map((src) => {
                              const external = src.url.startsWith("http");
                              return (
                                <a
                                  key={`${src.url}-${src.citationNumber}`}
                                  href={src.url}
                                  target={external ? "_blank" : undefined}
                                  rel={
                                    external ? "noopener noreferrer" : undefined
                                  }
                                  title={
                                    src.chunkCount > 1
                                      ? `${src.label} (${src.chunkCount} excerpts)`
                                      : src.label
                                  }
                                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-line bg-bg px-2 py-0.5 font-mono text-[11px] leading-snug text-muted transition-colors hover:border-line-strong hover:text-fg"
                                >
                                  <span className="shrink-0 whitespace-nowrap text-subtle">
                                    [{src.citationNumber}]
                                  </span>
                                  <span className="min-w-0 truncate">
                                    {src.label}
                                  </span>
                                  {external && (
                                    <ArrowUpRight
                                      className="h-3 w-3 shrink-0 text-subtle"
                                      aria-hidden="true"
                                    />
                                  )}
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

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
      <footer className="shrink-0 border-t border-line px-3.5 pt-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:pb-2.5">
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
            className="max-h-28 min-h-[22px] flex-1 resize-none bg-transparent text-[13.5px] leading-snug text-fg placeholder:text-subtle focus:outline-none"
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
