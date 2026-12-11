"use client";

import dynamic from "next/dynamic";

function ChessSkeleton() {
  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
      <div className="aspect-square w-[240px] shrink-0 rounded-lg border border-line bg-tint sm:w-[256px]" />
      <div className="flex-1 space-y-3 pt-1">
        <div className="h-4 w-48 rounded bg-tint" />
        <div className="h-5 w-56 rounded bg-tint" />
        <div className="flex flex-wrap gap-2 pt-2">
          <div className="h-9 w-16 rounded-lg bg-tint" />
          <div className="h-9 w-20 rounded-lg bg-tint" />
          <div className="h-9 w-28 rounded-lg bg-tint" />
        </div>
      </div>
    </div>
  );
}

const ChessPuzzleClient = dynamic(() => import("./ChessPuzzleClient"), {
  ssr: false,
  loading: () => <ChessSkeleton />,
});

export function ChessSection() {
  return (
    <section id="chess" className="scroll-mt-16 py-12 sm:py-16">
      <p className="eyebrow mb-2">Chess</p>
      <h2 className="text-[22px] font-medium tracking-[-0.02em] text-fg sm:text-[24px]">
        Your move.
      </h2>
      <p className="mb-8 mt-1.5 text-[14.5px] text-muted">
        A little something for the curious.
      </p>

      <ChessPuzzleClient />
    </section>
  );
}
