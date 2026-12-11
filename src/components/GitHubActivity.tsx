"use client";

import { ArrowUpRight } from "lucide-react";
import { useTheme } from "next-themes";
import { Component, useSyncExternalStore, type ReactNode } from "react";
import { GitHubCalendar } from "react-github-calendar";
import "react-github-calendar/tooltips.css";

interface GitHubActivityProps {
  username: string;
  profileUrl: string;
}

class CalendarErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

const emptySubscribe = () => () => {};

const ACTIVITY_THEME = {
  light: ["#ebebef", "#cce9d7", "#7cd3a2", "#34b572", "#1f9d55"],
  dark: ["#1c1c20", "#133527", "#1e5d42", "#2b9365", "#3ecf8e"],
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
          className="link inline-flex min-h-11 items-center gap-1 rounded-sm font-mono text-xs text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
        >
          @{username}
          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
        </a>
      </div>

      <div className="rounded-xl border border-line bg-card p-4 shadow-[var(--shadow)] sm:p-5">
        {mounted ? (
          <CalendarErrorBoundary
            fallback={
              <p className="py-6 text-center font-mono text-xs text-subtle">
                Unable to load GitHub contributions right now. View live
                activity on{" "}
                <a
                  href={profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="link text-fg"
                >
                  github.com/{username}
                </a>
                .
              </p>
            }
          >
            <div className="fade-enter overflow-x-auto text-muted [&_svg]:max-w-full">
              <GitHubCalendar
                username={username}
                year="last"
                colorScheme={colorScheme}
                theme={ACTIVITY_THEME}
                blockSize={10}
                blockMargin={3}
                blockRadius={3}
                fontSize={12}
                showWeekdayLabels={false}
                showTotalCount={false}
                showColorLegend={false}
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-subtle">
                <span>Contributions over the last 12 months</span>
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span>Less</span>
                  {ACTIVITY_THEME[colorScheme].map((color) => (
                    <span
                      key={color}
                      className="inline-block size-2.5 rounded-[2px]"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                  <span>More</span>
                </div>
              </div>
            </div>
          </CalendarErrorBoundary>
        ) : (
          <div className="h-[138px] w-full animate-pulse rounded-lg bg-tint" />
        )}
      </div>
    </section>
  );
}
