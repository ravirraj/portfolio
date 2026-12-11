"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ToastContext";
import { PORTFOLIO } from "@/data/portfolio";

/** Copies the portfolio email with toast feedback and mailto fallback. */
export function useCopyEmail() {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(PORTFOLIO.email);
      setCopied(true);
      showToast("Email copied to clipboard");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast("Could not copy email — opening mail client");
      window.location.href = `mailto:${PORTFOLIO.email}`;
    }
  }

  return { copied, copyEmail };
}
