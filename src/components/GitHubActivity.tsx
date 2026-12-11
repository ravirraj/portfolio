"use client";

import { ArrowUpRight } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { GitHubCalendar } from "react-github-calendar";
import "react-github-calendar/tooltips.css";

interface GitHubActivityProps {
  username: string;
  profileUrl: string;
}

const emptySubscribe = () => () => {};

const HALLOWEEN_THEME = {
  light: ["#ebebef", "#ffee4a", "#ffc501", "#fe9600", "#d94e04"],
  dark: ["#1c1c20", "#631c03", "#bd561d", "#fa7a18", "#fddf68"],
};

export function GitHubActivity({ username, profileUrl }: GitHubActivityProps) {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  const colorScheme = mounted && resolvedTheme === "light" ? "light" : "dark";

  return (
    <section id="activity" className="scroll-mt-16 py-12 sm:py-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Activity</p>
          <h2 className="text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
            Open source &amp; commits
          </h2>
        </div>

        <a
          href={profileUrl}
          target="_blank"
          rel="noreferrer"
          className="link inline-flex items-center gap-1 font-mono text-xs text-muted hover:text-fg"
        >
          @{username}
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>

      <div className="rounded-xl border border-line bg-card p-4 shadow-[var(--shadow)] sm:p-5">
        {mounted ? (
          <div className="fade-enter overflow-x-auto text-muted [&_svg]:max-w-full">
            <GitHubCalendar
              username={username}
              year="last"
              colorScheme={colorScheme}
              theme={HALLOWEEN_THEME}
              blockSize={10}
              blockMargin={3}
              blockRadius={3}
              fontSize={12}
              showWeekdayLabels={false}
            />
          </div>
        ) : (
          <div className="h-[138px] w-full animate-pulse rounded-lg bg-tint" />
        )}
      </div>
    </section>
  );
}
