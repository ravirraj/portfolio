"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const isDark = mounted ? resolvedTheme === "dark" : true;

  function toggleTheme() {
    const nextTheme = isDark ? "light" : "dark";
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    const root = document.documentElement;
    root.classList.add("theme-switching");

    if (
      typeof doc.startViewTransition === "function" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const transition = doc.startViewTransition(() => {
        setTheme(nextTheme);
      });
      transition.finished.finally(() => {
        root.classList.remove("theme-switching");
      });
    } else {
      setTheme(nextTheme);
      requestAnimationFrame(() => root.classList.remove("theme-switching"));
    }
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="pressable relative inline-flex size-11 items-center justify-center rounded-[9px] border border-line bg-tint text-subtle hover:-translate-y-0.5 hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:size-9"
    >
      <Sun
        className={`h-4 w-4 transition-[opacity,transform,filter] duration-200 ease-out ${
          isDark
            ? "scale-90 opacity-0 blur-[2px]"
            : "scale-100 opacity-100 blur-0"
        }`}
        aria-hidden="true"
      />
      <Moon
        className={`absolute h-4 w-4 transition-[opacity,transform,filter] duration-200 ease-out ${
          isDark
            ? "scale-100 opacity-100 blur-0"
            : "scale-90 opacity-0 blur-[2px]"
        }`}
        aria-hidden="true"
      />
    </button>
  );
}
