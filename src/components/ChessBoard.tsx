"use client";

import { Chess, type PieceSymbol, type Square } from "chess.js";
import { useMemo, useRef, useState } from "react";
import { ChessPieceSvg } from "./ChessPieceSvg";

interface ChessBoardProps {
  fen: string;
  orientation: "w" | "b";
  disabled?: boolean;
  lastMove: { from: Square; to: Square } | null;
  hintSquare: Square | null;
  wrongSquare: Square | null;
  onMoveAttempt: (from: Square, to: Square, promotion?: PieceSymbol) => void;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"] as const;

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

export function ChessBoard({
  fen,
  orientation,
  disabled = false,
  lastMove,
  hintSquare,
  wrongSquare,
  onMoveAttempt,
}: ChessBoardProps) {
  const [selection, setSelection] = useState<{
    fen: string;
    square: Square;
  } | null>(null);
  const [promotionState, setPromotionState] = useState<{
    fen: string;
    from: Square;
    to: Square;
  } | null>(null);
  const squareRefs = useRef<Partial<Record<Square, HTMLButtonElement | null>>>(
    {},
  );

  const selected = selection?.fen === fen ? selection.square : null;
  const pendingPromotion =
    promotionState?.fen === fen
      ? { from: promotionState.from, to: promotionState.to }
      : null;

  const chess = useMemo(() => new Chess(fen), [fen]);
  const turn = chess.turn();

  const squares = useMemo(() => {
    const ranks = orientation === "w" ? RANKS : [...RANKS].reverse();
    const files = orientation === "w" ? FILES : [...FILES].reverse();
    const list: Square[] = [];
    for (const rank of ranks) {
      for (const file of files) {
        list.push(`${file}${rank}` as Square);
      }
    }
    return list;
  }, [orientation]);

  const legalTargets = useMemo(() => {
    if (!selected || disabled) return new Map<Square, boolean>();
    const moves = chess.moves({ square: selected, verbose: true });
    const map = new Map<Square, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selected, disabled]);

  function tryMove(from: Square, to: Square) {
    if (disabled) return;
    const moves = chess.moves({ square: from, verbose: true });
    const matching = moves.filter((m) => m.to === to);
    if (matching.length === 0) {
      setSelection(null);
      return;
    }

    if (matching.some((m) => m.promotion)) {
      setPromotionState({ fen, from, to });
      return;
    }

    setSelection(null);
    onMoveAttempt(from, to);
  }

  function handleSquareClick(sq: Square) {
    if (disabled || pendingPromotion) return;

    if (selected === sq) {
      setSelection(null);
      return;
    }

    if (selected && legalTargets.has(sq)) {
      tryMove(selected, sq);
      return;
    }

    const piece = chess.get(sq);
    if (piece && piece.color === turn) {
      setSelection({ fen, square: sq });
    } else {
      setSelection(null);
    }
  }

  function handleSquareKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (e.key === "Escape") {
      setSelection(null);
      setPromotionState(null);
      return;
    }

    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = index + 1 < 64 ? index + 1 : null;
    else if (e.key === "ArrowLeft")
      nextIndex = index - 1 >= 0 ? index - 1 : null;
    else if (e.key === "ArrowDown")
      nextIndex = index + 8 < 64 ? index + 8 : null;
    else if (e.key === "ArrowUp") nextIndex = index - 8 >= 0 ? index - 8 : null;

    if (nextIndex !== null) {
      e.preventDefault();
      squareRefs.current[squares[nextIndex]]?.focus();
    }
  }

  const bottomRank = orientation === "w" ? "1" : "8";
  const leftFile = orientation === "w" ? "a" : "h";

  return (
    <div className="relative w-[240px] shrink-0 select-none sm:w-[256px]">
      <div
        role="grid"
        aria-label="Chessboard"
        className="grid aspect-square w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-lg border border-line"
      >
        {squares.map((sq, index) => {
          const file = sq[0];
          const rank = sq[1];
          const fileIdx = sq.charCodeAt(0) - 97;
          const rankNum = Number(rank);
          const isLightSquare = (fileIdx + rankNum) % 2 === 1;
          const piece = chess.get(sq);
          const isSelected = selected === sq;
          const isTarget = legalTargets.has(sq);
          const isCapture = legalTargets.get(sq) === true;
          const isLastMove =
            lastMove?.from === sq || lastMove?.to === sq;
          const isHint = hintSquare === sq;
          const isWrong = wrongSquare === sq;
          const canInteractWithPiece = Boolean(
            !disabled && piece && piece.color === turn,
          );

          const pieceLabel = piece
            ? `${piece.color === "w" ? "White" : "Black"} ${PIECE_NAMES[piece.type]}`
            : "empty";

          return (
            <button
              key={sq}
              ref={(el) => {
                squareRefs.current[sq] = el;
              }}
              type="button"
              role="gridcell"
              aria-label={`${sq}, ${pieceLabel}${isSelected ? ", selected" : ""}${isHint ? ", hint" : ""}`}
              aria-selected={isSelected}
              onClick={() => handleSquareClick(sq)}
              onKeyDown={(e) => handleSquareKeyDown(e, index)}
              draggable={canInteractWithPiece}
              onDragStart={(e) => {
                if (!canInteractWithPiece) {
                  e.preventDefault();
                  return;
                }
                setSelection({ fen, square: sq });
                e.dataTransfer.setData("text/plain", sq);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (!disabled) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (disabled) return;
                const from = e.dataTransfer.getData("text/plain") as Square;
                if (from && from !== sq) {
                  tryMove(from, sq);
                }
              }}
              style={{
                backgroundColor: isLightSquare
                  ? "var(--board-light)"
                  : "var(--board-dark)",
              }}
              className="relative flex items-center justify-center focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
            >
              {isLastMove && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-accent/15"
                />
              )}

              {isSelected && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-accent/25 ring-1 ring-inset ring-accent"
                />
              )}

              {isHint && !isSelected && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-accent"
                />
              )}

              {isWrong && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-fg/15 ring-2 ring-inset ring-fg/60"
                />
              )}

              {piece && (
                <ChessPieceSvg
                  type={piece.type}
                  color={piece.color}
                  className="relative z-[1] h-[82%] w-[82%] transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
                />
              )}

              {isTarget && !isCapture && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none relative z-[2] h-2 w-2 rounded-full bg-fg/35"
                />
              )}

              {isTarget && isCapture && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-1 z-[2] rounded-full border-2 border-fg/40"
                />
              )}

              {file === leftFile && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute start-0.5 top-0.5 font-mono text-[8.5px] leading-none text-subtle/80"
                >
                  {rank}
                </span>
              )}

              {rank === bottomRank && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0.5 end-0.5 font-mono text-[8.5px] leading-none text-subtle/80"
                >
                  {file}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {pendingPromotion && (
        <div
          role="dialog"
          aria-label="Choose promotion piece"
          className="absolute inset-x-2 top-1/2 z-20 flex -translate-y-1/2 items-center justify-center gap-1.5 rounded-lg border border-line bg-card p-1.5 shadow-[var(--shadow-lg)]"
        >
          {(["q", "r", "b", "n"] as const).map((promo) => (
            <button
              key={promo}
              type="button"
              aria-label={`Promote to ${PIECE_NAMES[promo]}`}
              onClick={() => {
                const { from, to } = pendingPromotion;
                setPromotionState(null);
                setSelection(null);
                onMoveAttempt(from, to, promo);
              }}
              className="flex size-11 items-center justify-center rounded-md border border-line bg-tint hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ChessPieceSvg type={promo} color={turn} className="size-7" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
