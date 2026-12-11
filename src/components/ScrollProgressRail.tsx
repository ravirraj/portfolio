"use client";

import { useEffect, useRef, useState } from "react";

const SECTIONS = [
  { id: "top", label: "Intro" },
  { id: "work", label: "Experience" },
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

  return (
    <nav
      aria-label="Sections"
      onMouseEnter={() => {
        setScrolling(true);
        if (idleTimer.current) clearTimeout(idleTimer.current);
      }}
      onMouseLeave={() => {
        idleTimer.current = setTimeout(() => setScrolling(false), 700);
      }}
      className={`no-print fixed end-0 top-1/2 z-40 hidden -translate-y-1/2 items-center justify-end pe-5 transition-opacity duration-500 lg:flex xl:pe-8 ${
        scrolling ? "opacity-100" : "opacity-35 hover:opacity-100"
      }`}
    >
      <div className="flex flex-col items-end gap-2.5 rounded-full border border-line bg-tint/90 px-2 py-3 backdrop-blur-md">
        {SECTIONS.map((section) => {
          const isActive = activeId === section.id;
          return (
            <a
              key={section.id}
              href={`#${section.id}`}
              aria-label={section.label}
              aria-current={isActive ? "true" : undefined}
              title={section.label}
              className="group relative flex items-center justify-center p-0.5"
            >
              <span
                className={`relative block w-1.5 overflow-hidden rounded-[2px] bg-line-strong transition-[height] duration-700 ease-[cubic-bezier(0.65,0,0.35,1)] ${
                  isActive ? "h-9" : "h-1.5 group-hover:bg-subtle"
                }`}
              >
                {isActive && (
                  <span
                    className="absolute inset-0 block bg-fg transition-transform duration-150 ease-out"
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
  );
}
