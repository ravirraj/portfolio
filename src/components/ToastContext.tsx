"use client";

import { Check } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface ToastContextValue {
  showToast: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleHide = useCallback((delay = 2000) => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      setVisible(false);
    }, delay);
  }, []);

  const showToast = useCallback(
    (msg: string) => {
      setMessage(msg);
      setVisible(true);
      scheduleHide(2000);
    },
    [scheduleHide],
  );

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        onPointerEnter={() => {
          if (hideTimer.current) clearTimeout(hideTimer.current);
        }}
        onPointerLeave={() => {
          if (visible) scheduleHide(1000);
        }}
        className={`no-print fixed bottom-6 left-1/2 z-50 -translate-x-1/2 transition-[opacity,transform,filter] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
          visible && message
            ? "pointer-events-auto translate-y-0 opacity-100 blur-0"
            : "pointer-events-none translate-y-2 opacity-0 blur-[2px]"
        }`}
      >
        {message && (
          <div className="flex items-center gap-2 rounded-full border border-line bg-elevated px-3.5 py-2 text-xs font-medium text-fg shadow-[var(--shadow-lg)]">
            <Check className="h-3.5 w-3.5 text-green" aria-hidden="true" />
            <span>{message}</span>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
