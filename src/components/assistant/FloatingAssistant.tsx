"use client";

import { MessageSquare, X } from "lucide-react";
import {
  type ComponentType,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { AssistantApiError, streamAssistantChat } from "@/lib/assistant/sse";
import type { ChatMessage } from "@/lib/assistant/types";
import type { AssistantPanelProps } from "./AssistantPanel";
import { AssistantPanelShell } from "./AssistantPanelShell";

type PanelComponentType = ComponentType<AssistantPanelProps>;

let cachedPanel: PanelComponentType | null = null;
let panelPromise: Promise<PanelComponentType> | null = null;

function loadAssistantPanel(): Promise<PanelComponentType> {
  if (cachedPanel) return Promise.resolve(cachedPanel);
  if (!panelPromise) {
    panelPromise = import("./AssistantPanel")
      .then((mod) => {
        cachedPanel = mod.AssistantPanel;
        return mod.AssistantPanel;
      })
      .catch((err) => {
        // Clear failed promise so a subsequent retry can recover.
        panelPromise = null;
        throw err;
      });
  }
  return panelPromise;
}

function shouldIdlePreload(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (conn?.saveData) return false;
  if (conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") {
    return false;
  }
  return true;
}

function makeId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function FloatingAssistant() {
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [PanelComponent, setPanelComponent] = useState<PanelComponentType | null>(
    () => cachedPanel,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const launcherRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const sendingRef = useRef(false);

  const ensurePanelLoaded = useCallback(() => {
    if (PanelComponent) return;
    setLoadError(null);
    void loadAssistantPanel()
      .then((Comp) => {
        setPanelComponent(() => Comp);
      })
      .catch(() => {
        setLoadError(
          "Unable to load the assistant interface. Check your connection and try again.",
        );
      });
  }, [PanelComponent]);

  // Idle-time preload after critical homepage resources settle, respecting Save-Data / 2G.
  useEffect(() => {
    if (cachedPanel || !shouldIdlePreload()) return;

    let cancelled = false;
    let idleId: number | undefined;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const triggerPreload = () => {
      if (cancelled) return;
      void loadAssistantPanel()
        .then((Comp) => {
          if (!cancelled) setPanelComponent(() => Comp);
        })
        .catch(() => {
          // Silent on background preload; explicit open/retry handles errors.
        });
    };

    const scheduleIdle = () => {
      if (cancelled) return;
      if (typeof window !== "undefined" && "requestIdleCallback" in window) {
        idleId = window.requestIdleCallback(triggerPreload, { timeout: 2500 });
      } else {
        timerId = setTimeout(triggerPreload, 1200);
      }
    };

    if (document.readyState === "complete") {
      scheduleIdle();
    } else {
      window.addEventListener("load", scheduleIdle, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener("load", scheduleIdle);
      if (idleId !== undefined && "cancelIdleCallback" in window) {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, []);

  const handleToggle = useCallback(() => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setHasOpened(true);
        ensurePanelLoaded();
      } else {
        requestAnimationFrame(() => launcherRef.current?.focus());
      }
      return next;
    });
  }, [ensurePanelLoaded]);

  const handleClose = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => launcherRef.current?.focus());
  }, []);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleReset = useCallback(() => {
    requestSeqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    sendingRef.current = false;
    setIsStreaming(false);
    setMessages([]);
    setDraft("");
  }, []);

  const submitMessage = useCallback(
    async (text: string, baseHistory: ChatMessage[]) => {
      const trimmed = text.trim();
      if (!trimmed || sendingRef.current) return;

      sendingRef.current = true;
      const reqId = ++requestSeqRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsg: ChatMessage = {
        id: makeId(),
        role: "user",
        content: trimmed,
      };
      const assistantId = makeId();
      const placeholder: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
      };

      setMessages([...baseHistory, userMsg, placeholder]);
      setDraft("");
      setIsStreaming(true);

      let receivedDone = false;
      let receivedError = false;
      let bufferedDelta = "";
      let flushRaf = 0;

      const flushDeltas = () => {
        flushRaf = 0;
        if (!bufferedDelta || requestSeqRef.current !== reqId) return;
        const chunk = bufferedDelta;
        bufferedDelta = "";
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: m.content + chunk } : m,
          ),
        );
      };

      try {
        await streamAssistantChat({
          message: trimmed,
          history: baseHistory,
          signal: controller.signal,
          onEvent: (ev) => {
            if (requestSeqRef.current !== reqId) return;

            if (ev.type === "delta") {
              bufferedDelta += ev.delta;
              if (!flushRaf) {
                flushRaf = requestAnimationFrame(flushDeltas);
              }
            } else if (ev.type === "citations") {
              if (flushRaf) {
                cancelAnimationFrame(flushRaf);
                flushDeltas();
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        sources: ev.sources,
                        status: ev.status,
                        relatedProjects: ev.relatedProjects,
                      }
                    : m,
                ),
              );
            } else if (ev.type === "done") {
              receivedDone = true;
              if (flushRaf) {
                cancelAnimationFrame(flushRaf);
                flushDeltas();
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, fallbackUsed: ev.fallbackUsed }
                    : m,
                ),
              );
            } else if (ev.type === "error") {
              receivedError = true;
              if (flushRaf) {
                cancelAnimationFrame(flushRaf);
                flushDeltas();
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        error: ev.message,
                        interrupted: m.content.length > 0,
                        retryable: true,
                      }
                    : m,
                ),
              );
            }
          },
        });

        if (flushRaf) {
          cancelAnimationFrame(flushRaf);
          flushDeltas();
        }

        if (
          requestSeqRef.current === reqId &&
          !receivedDone &&
          !receivedError &&
          !controller.signal.aborted
        ) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    interrupted: true,
                    error: "Response stream ended unexpectedly.",
                    retryable: true,
                  }
                : m,
            ),
          );
        }
      } catch (err) {
        if (flushRaf) cancelAnimationFrame(flushRaf);
        if (requestSeqRef.current !== reqId) return;

        if (controller.signal.aborted) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    interrupted: true,
                    error: m.content ? "Generation stopped." : "Cancelled.",
                    retryable: true,
                  }
                : m,
            ),
          );
        } else {
          const message =
            err instanceof AssistantApiError
              ? err.message
              : "Network error while contacting the assistant.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    error: message,
                    interrupted: m.content.length > 0,
                    retryable: !(err instanceof AssistantApiError && err.status === 400),
                  }
                : m,
            ),
          );
        }
      } finally {
        if (requestSeqRef.current === reqId) {
          sendingRef.current = false;
          abortRef.current = null;
          setIsStreaming(false);
        }
      }
    },
    [],
  );

  const handleSend = useCallback(
    (text: string) => {
      void submitMessage(text, messages);
    },
    [messages, submitMessage],
  );

  const handleRetry = useCallback(
    (failedAssistantId: string) => {
      const idx = messages.findIndex((m) => m.id === failedAssistantId);
      if (idx <= 0) return;
      const precedingUser = messages[idx - 1];
      if (!precedingUser || precedingUser.role !== "user") return;
      const trimmedHistory = messages.slice(0, idx - 1);
      void submitMessage(precedingUser.content, trimmedHistory);
    },
    [messages, submitMessage],
  );

  return (
    <>
      {hasOpened &&
        (PanelComponent ? (
          <PanelComponent
            open={open}
            messages={messages}
            draft={draft}
            isStreaming={isStreaming}
            onDraftChange={setDraft}
            onSend={handleSend}
            onStop={handleStop}
            onReset={handleReset}
            onRetry={handleRetry}
            onClose={handleClose}
          />
        ) : (
          <AssistantPanelShell
            open={open}
            error={loadError}
            onRetryLoad={ensurePanelLoaded}
            onClose={handleClose}
          />
        ))}

      <button
        ref={launcherRef}
        type="button"
        onClick={handleToggle}
        onMouseEnter={ensurePanelLoaded}
        onFocus={ensurePanelLoaded}
        onPointerDown={ensurePanelLoaded}
        onTouchStart={ensurePanelLoaded}
        aria-label={open ? "Close assistant" : "Ask about my work"}
        aria-expanded={open}
        title="Ask about my work."
        className={[
          "no-print fixed bottom-6 right-6 z-50 h-14 w-14 items-center justify-center rounded-full bg-fg text-bg shadow-[var(--shadow-lg)] transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100",
          open ? "hidden sm:flex" : "flex",
        ].join(" ")}
      >
        {open ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <MessageSquare className="h-5 w-5" aria-hidden="true" />
        )}
      </button>
    </>
  );
}
