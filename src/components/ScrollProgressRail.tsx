"use client";

import { useEffect, useRef, useState } from "react";

const SECTIONS = [
  { id: "top", label: "Intro" },
  { id: "work", label: "Open Source" },
  { id: "projects", label: "Projects" },
  { id: "stack", label: "Stack" },
  { id: "activity", label: "Activity" },
  { id: "education", label: "Education" },
  { id: "contact", label: "Contact" },
];

export function ScrollProgressRail() {
  const [activeId, setActiveId] = useState("top");
  const [progress, setProgress] = useState(0);
  const [scrolling, setScrolling] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function updateScroll() {
      setScrolling(true);
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => setScrolling(false), 1400);

      const scrollY = window.scrollY;
      const viewportH = window.innerHeight;
      const anchor = scrollY + viewportH * 0.35;

      let current = SECTIONS[0].id;
      let currentProgress = 0;

      for (let i = 0; i < SECTIONS.length; i++) {
        const el = document.getElementById(SECTIONS[i].id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const top = rect.top + scrollY;
        const height = Math.max(rect.height, 1);

        if (anchor >= top) {
          current = SECTIONS[i].id;
          currentProgress = Math.min(1, Math.max(0, (anchor - top) / height));
        }
      }

      setActiveId(current);
      setProgress(currentProgress);
    }

    updateScroll();
    window.addEventListener("scroll", updateScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", updateScroll);
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  const activeLabel =
    SECTIONS.find((s) => s.id === activeId)?.label ?? SECTIONS[0].label;

  return (
    <>
      <nav
        aria-label="Sections"
        onMouseEnter={() => {
          setScrolling(true);
          if (idleTimer.current) clearTimeout(idleTimer.current);
        }}
        onMouseLeave={() => {
          idleTimer.current = setTimeout(() => setScrolling(false), 700);
        }}
        className={`no-print fixed end-0 top-1/2 z-40 hidden -translate-y-1/2 items-center justify-end gap-2.5 pe-5 transition-opacity duration-500 lg:flex xl:pe-8 ${
          scrolling
            ? "opacity-100"
            : "opacity-70 focus-within:opacity-100 hover:opacity-100"
        }`}
      >
        <span className="pointer-events-none rounded-md border border-line bg-card/90 px-2 py-0.5 font-mono text-[10.5px] text-muted shadow-[var(--shadow)] backdrop-blur-sm">
          {activeLabel}
        </span>
        <div className="flex flex-col items-end gap-1 rounded-full border border-line bg-tint/90 px-1.5 py-2.5 backdrop-blur-md">
          {SECTIONS.map((section) => {
            const isActive = activeId === section.id;
            return (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-label={section.label}
                aria-current={isActive ? "true" : undefined}
                className="group relative flex min-h-6 min-w-6 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="pointer-events-none absolute end-8 hidden whitespace-nowrap rounded-md border border-line bg-elevated px-2 py-0.5 font-mono text-[10.5px] text-fg shadow-[var(--shadow-lg)] group-hover:block group-focus-visible:block">
                  {section.label}
                </span>
                <span
                  className={`relative block w-1.5 overflow-hidden rounded-[2px] bg-line-strong transition-[height] duration-700 ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none ${
                    isActive ? "h-8" : "h-1.5 group-hover:bg-subtle"
                  }`}
                >
                  {isActive && (
                    <span
                      className="absolute inset-0 block bg-fg transition-transform duration-150 ease-out motion-reduce:transition-none"
                      style={{
                        transform: `translateY(${(1 - progress) * -100}%)`,
                      }}
                    />
                  )}
                </span>
              </a>
            );
          })}
        </div>
      </nav>

      <nav
        aria-label="Mobile section navigation"
        className="no-print fixed inset-x-0 bottom-3 z-40 flex justify-center px-4 lg:hidden"
      >
        <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-card/90 p-1 shadow-[var(--shadow-lg)] backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {SECTIONS.map((section) => {
            const isActive = activeId === section.id;
            return (
              <a
                key={section.id}
                href={`#${section.id}`}
                aria-current={isActive ? "true" : undefined}
                className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-3 font-mono text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  isActive
                    ? "bg-fg font-medium text-bg"
                    : "text-muted hover:text-fg"
                }`}
              >
                {section.label}
              </a>
            );
          })}
        </div>
      </nav>
    </>
  );
}
