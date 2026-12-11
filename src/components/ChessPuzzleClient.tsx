"use client";

import { Chess, type PieceSymbol, type Square } from "chess.js";
import {
  ArrowUpRight,
  Check,
  Eye,
  Lightbulb,
  RotateCcw,
  SkipForward,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BUNDLED_PUZZLES,
  fetchDailyPuzzle,
  reconstructPuzzlePosition,
  type ChessPuzzleData,
} from "@/lib/chess-puzzle";
import { ChessBoard } from "./ChessBoard";

type PuzzleStatus = "idle" | "correct" | "wrong" | "solved" | "revealed";

const INITIAL_PUZZLE = BUNDLED_PUZZLES[0];
const INITIAL_POS = reconstructPuzzlePosition(
  INITIAL_PUZZLE.pgn,
  INITIAL_PUZZLE.initialPly,
);

function parseUci(uci: string): {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
} {
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: uci.length > 4 ? (uci[4] as PieceSymbol) : undefined,
  };
}

function getStatusText(
  loading: boolean,
  status: PuzzleStatus,
  solutionSan: string[],
  hintSquare: Square | null,
): string {
  if (loading) return "Loading daily puzzle…";
  if (status === "solved") return "Puzzle solved.";
  if (status === "revealed") return `Solution: ${solutionSan.join(" → ")}`;
  if (status === "wrong") return "Not quite — try another move.";
  if (status === "correct") return "Good move — keep going.";
  if (hintSquare) return `Hint: move the piece on ${hintSquare}.`;
  return "Find the best continuation.";
}

export default function ChessPuzzleClient() {
  const [dailyPuzzle, setDailyPuzzle] = useState<ChessPuzzleData | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);
  const [puzzleIndex, setPuzzleIndex] = useState<number>(-1);
  const [puzzle, setPuzzle] = useState<ChessPuzzleData>(INITIAL_PUZZLE);

  const [fen, setFen] = useState<string>(INITIAL_POS.fen);
  const [orientation, setOrientation] = useState<"w" | "b">(INITIAL_POS.turn);
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(
    INITIAL_POS.lastMove,
  );

  const [stepIndex, setStepIndex] = useState(0);
  const [status, setStatus] = useState<PuzzleStatus>("idle");
  const [hintSquare, setHintSquare] = useState<Square | null>(null);
  const [wrongSquare, setWrongSquare] = useState<Square | null>(null);
  const [solutionSan, setSolutionSan] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const replyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wrongTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (replyTimer.current) clearTimeout(replyTimer.current);
    if (wrongTimer.current) clearTimeout(wrongTimer.current);
  }, []);

  const loadPuzzle = useCallback(
    (next: ChessPuzzleData) => {
      clearTimers();
      const pos = reconstructPuzzlePosition(next.pgn, next.initialPly);
      setPuzzle(next);
      setFen(pos.fen);
      setOrientation(pos.turn);
      setLastMove(pos.lastMove);
      setStepIndex(0);
      setStatus("idle");
      setHintSquare(null);
      setWrongSquare(null);
      setSolutionSan([]);
    },
    [clearTimers],
  );

  useEffect(() => {
    let cancelled = false;
    fetchDailyPuzzle().then(({ puzzle: loaded, usedFallback: fallback }) => {
      if (cancelled) return;
      setDailyPuzzle(loaded);
      setUsedFallback(fallback);
      setPuzzleIndex(-1);
      loadPuzzle(loaded);
      setLoading(false);
    });
    return () => {
      cancelled = true;
      clearTimers();
    };
  }, [loadPuzzle, clearTimers]);

  function handleMoveAttempt(
    from: Square,
    to: Square,
    promotion?: PieceSymbol,
  ) {
    if (status === "solved" || status === "revealed") return;

    const candidate = new Chess(fen);
    const played = candidate.move({ from, to, promotion });
    if (!played) return;

    const uci = `${from}${to}${promotion ?? ""}`;
    const expected = puzzle.solution[stepIndex];
    const isMatch = uci === expected || candidate.isCheckmate();

    if (!isMatch) {
      setWrongSquare(to);
      setStatus("wrong");
      if (wrongTimer.current) clearTimeout(wrongTimer.current);
      wrongTimer.current = setTimeout(() => setWrongSquare(null), 550);
      return;
    }

    setHintSquare(null);
    setWrongSquare(null);
    setFen(candidate.fen());
    setLastMove({ from, to });

    const nextStep = stepIndex + 1;
    if (nextStep >= puzzle.solution.length || candidate.isCheckmate()) {
      setStepIndex(nextStep);
      setStatus("solved");
      window.dispatchEvent(new CustomEvent("portfolio:chess-solved"));
      return;
    }

    setStatus("correct");
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    if (replyTimer.current) clearTimeout(replyTimer.current);
    replyTimer.current = setTimeout(
      () => {
        const replyMove = parseUci(puzzle.solution[nextStep]);
        const afterReply = new Chess(candidate.fen());
        const playedReply = afterReply.move(replyMove);
        if (playedReply) {
          setFen(afterReply.fen());
          setLastMove({ from: playedReply.from, to: playedReply.to });
        }
        setStepIndex(nextStep + 1);
      },
      reduced ? 0 : 240,
    );
  }

  function handleHint() {
    if (status === "solved" || status === "revealed") return;
    const expected = puzzle.solution[stepIndex];
    if (!expected) return;
    setHintSquare(expected.slice(0, 2) as Square);
    setWrongSquare(null);
  }

  function handleReset() {
    loadPuzzle(puzzle);
  }

  function handleReveal() {
    clearTimers();
    const pos = reconstructPuzzlePosition(puzzle.pgn, puzzle.initialPly);
    const replay = new Chess(pos.fen);
    const sanList: string[] = [];
    let finalMove: { from: Square; to: Square } | null = pos.lastMove;

    for (const uci of puzzle.solution) {
      const m = replay.move(parseUci(uci));
      if (m) {
        sanList.push(m.san);
        finalMove = { from: m.from, to: m.to };
      }
    }

    setFen(replay.fen());
    setLastMove(finalMove);
    setStepIndex(puzzle.solution.length);
    setHintSquare(null);
    setWrongSquare(null);
    setSolutionSan(sanList);
    setStatus("revealed");
  }

  function handleNextPuzzle() {
    const pool = dailyPuzzle
      ? BUNDLED_PUZZLES.filter((p) => p.id !== dailyPuzzle.id)
      : BUNDLED_PUZZLES;

    if (puzzleIndex + 1 < pool.length) {
      const nextIdx = puzzleIndex + 1;
      setPuzzleIndex(nextIdx);
      loadPuzzle(pool[nextIdx]);
    } else if (dailyPuzzle) {
      setPuzzleIndex(-1);
      loadPuzzle(dailyPuzzle);
    } else {
      setPuzzleIndex(0);
      loadPuzzle(BUNDLED_PUZZLES[0]);
    }
  }

  const sideToMoveLabel =
    orientation === "w" ? "White to move" : "Black to move";

  const statusText = getStatusText(loading, status, solutionSan, hintSquare);

  const isFinished = status === "solved" || status === "revealed";

  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
      <ChessBoard
        fen={fen}
        orientation={orientation}
        disabled={loading || isFinished}
        lastMove={lastMove}
        hintSquare={hintSquare}
        wrongSquare={wrongSquare}
        onMoveAttempt={handleMoveAttempt}
      />

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-xs text-subtle tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-fg">
              <span
                aria-hidden="true"
                className={`inline-block size-2.5 rounded-full border border-line-strong ${
                  orientation === "w" ? "bg-[#fafafa]" : "bg-[#18181b]"
                }`}
              />
              {sideToMoveLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {puzzle.source === "daily" ? "Daily puzzle" : "Curated puzzle"} #
              {puzzle.id}
            </span>
            <span aria-hidden="true">·</span>
            <span>{puzzle.rating}</span>
            {usedFallback && puzzle.source === "curated" && (
              <>
                <span aria-hidden="true">·</span>
                <span>offline fallback</span>
              </>
            )}
          </div>

          <p
            aria-live="polite"
            className="flex min-h-[24px] items-center gap-2 text-[14px] leading-[1.55] text-muted"
          >
            {status === "solved" && (
              <Check
                className="h-4 w-4 shrink-0 text-green"
                aria-hidden="true"
              />
            )}
            {status === "wrong" && (
              <X className="h-4 w-4 shrink-0 text-fg" aria-hidden="true" />
            )}
            {hintSquare && status === "idle" && (
              <Lightbulb
                className="h-4 w-4 shrink-0 text-accent"
                aria-hidden="true"
              />
            )}
            <span className={status === "solved" ? "font-medium text-fg" : ""}>
              {statusText}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleHint}
            disabled={loading || isFinished}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-fg hover:border-line-strong hover:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 sm:min-h-9"
          >
            <Lightbulb className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
            <span>Hint</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={loading}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 sm:min-h-9"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleReveal}
            disabled={loading || isFinished}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 sm:min-h-9"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reveal solution</span>
          </button>

          <button
            type="button"
            onClick={handleNextPuzzle}
            disabled={loading}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-tint px-3 py-1.5 font-mono text-xs text-muted hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 sm:min-h-9"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Next puzzle</span>
          </button>
        </div>

        <p className="font-mono text-[11.5px] text-subtle">
          <a
            href={`https://lichess.org/training/${puzzle.id}`}
            target="_blank"
            rel="noreferrer"
            className="link inline-flex min-h-11 items-center gap-1 rounded-sm hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-0"
          >
            Puzzle via Lichess
            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </a>
        </p>
      </div>
    </div>
  );
}
