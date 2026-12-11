import { Chess, type Square } from "chess.js";

export interface ChessPuzzleData {
  id: string;
  rating: number;
  initialPly: number;
  solution: string[];
  themes: string[];
  pgn: string;
  source: "daily" | "curated";
}

export interface ReconstructedPosition {
  fen: string;
  turn: "w" | "b";
  lastMove: { from: Square; to: Square } | null;
}

const CACHE_KEY = "lichess-daily-puzzle-v1";

/**
 * Verified Lichess puzzles used as offline fallback and for "Next puzzle" cycling.
 */
export const BUNDLED_PUZZLES: ChessPuzzleData[] = [
  {
    id: "lagr7",
    rating: 1907,
    initialPly: 31,
    solution: ["g3g4", "h3g4", "e2g4"],
    themes: ["middlegame", "advantage", "short"],
    pgn: "f4 e6 Nf3 c5 e4 Be7 Be2 Bh4+ g3 Be7 d3 Nf6 Be3 O-O Nc3 d5 exd5 exd5 Bd2 d4 Ne4 Nc6 O-O Bh3 Rf2 Ng4 Nfg5 Nxf2 Kxf2 Bxg5 Nxg5 Qd7",
    source: "curated",
  },
  {
    id: "00sHx",
    rating: 1498,
    initialPly: 33,
    solution: ["a2e6", "d7d8", "f7f8"],
    themes: ["mateIn2", "middlegame", "short"],
    pgn: "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 d6 O-O Bg4 a4 a6 b4 Ba7 b5 axb5 axb5 Nce7 d3 Bxf2+ Kxf2 Rxa1 Kg1 Rxb1 Ba2 Ra1 Qb3 Qa8 Ba3 Rxf1+ Kxf1 Bxf3 Qxf7+ Kd7",
    source: "curated",
  },
  {
    id: "00sJb",
    rating: 2178,
    initialPly: 32,
    solution: ["a5e1", "d7d1", "e1e3", "c1b1", "e3b6"],
    themes: ["middlegame", "advantage", "fork", "long"],
    pgn: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 f3 Bg7 Be3 O-O Qd2 Nc6 O-O-O d5 Nxc6 bxc6 e5 Nd7 f4 f6 Nxd5 cxd5 Qxd5+ Kh8 exf6 Bxf6 Qxa8 Qa5 Rxd7",
    source: "curated",
  },
  {
    id: "00sO1",
    rating: 901,
    initialPly: 61,
    solution: ["e1a5", "b7b6", "f1d1"],
    themes: ["short", "advantage", "discoveredAttack"],
    pgn: "e4 d5 exd5 Qxd5 Nc3 Qa5 Bc4 c6 d3 Nf6 Bd2 Qc7 Nf3 Bg4 h3 Bh5 g4 Bg6 Qe2 Nbd7 O-O-O e6 Kb1 O-O-O Nh4 Bd6 a3 Kb8 Rdf1 Bf4 Be1 Ne5 Ba2 Nxd3 Nxg6 Nc1 Qf3 hxg6 Bc4 g5 a4 Qe5 Nd1 Qe4 Qxe4 Nxe4 Ne3 Rd4 Kxc1 Rxc4 Kb1 Rd4 Ng2 Rd1+ Ka2 Be5 h4 gxh4 Rxh4 Rhd8 Rhh1 Kc7",
    source: "curated",
  },
];

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Fetches today's Lichess daily puzzle with UTC-day localStorage caching
 * and graceful fallback to the verified bundled puzzle.
 */
export async function fetchDailyPuzzle(): Promise<{
  puzzle: ChessPuzzleData;
  usedFallback: boolean;
}> {
  const today = getUtcDateKey();

  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (raw) {
      const cached = JSON.parse(raw) as {
        date: string;
        puzzle: ChessPuzzleData;
      };
      if (cached.date === today && cached.puzzle?.pgn && cached.puzzle?.solution?.length) {
        return { puzzle: cached.puzzle, usedFallback: false };
      }
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch("https://lichess.org/api/puzzle/daily", {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`Lichess API returned ${res.status}`);
    }

    const json = (await res.json()) as {
      game?: { pgn?: string };
      puzzle?: {
        id?: string;
        rating?: number;
        initialPly?: number;
        solution?: string[];
        themes?: string[];
      };
    };

    if (
      !json.game?.pgn ||
      !json.puzzle?.id ||
      typeof json.puzzle.initialPly !== "number" ||
      !Array.isArray(json.puzzle.solution) ||
      json.puzzle.solution.length === 0
    ) {
      throw new Error("Incomplete Lichess puzzle payload");
    }

    const puzzle: ChessPuzzleData = {
      id: json.puzzle.id,
      rating: json.puzzle.rating ?? 1500,
      initialPly: json.puzzle.initialPly,
      solution: json.puzzle.solution,
      themes: json.puzzle.themes ?? [],
      pgn: json.game.pgn,
      source: "daily",
    };

    try {
      window.localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({ date: today, puzzle }),
      );
    } catch {
      // Ignore storage quota errors.
    }

    return { puzzle, usedFallback: false };
  } catch {
    return { puzzle: BUNDLED_PUZZLES[0], usedFallback: true };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Reconstructs the puzzle starting position from a PGN string and 0-based initialPly.
 */
export function reconstructPuzzlePosition(
  pgn: string,
  initialPly: number,
): ReconstructedPosition {
  const full = new Chess();
  full.loadPgn(pgn);
  const moves = full.history({ verbose: true });

  const board = new Chess();
  const targetPlies = Math.min(moves.length, initialPly + 1);
  let lastMove: { from: Square; to: Square } | null = null;

  for (let i = 0; i < targetPlies; i++) {
    const played = board.move(moves[i]);
    if (i === targetPlies - 1) {
      lastMove = { from: played.from, to: played.to };
    }
  }

  return {
    fen: board.fen(),
    turn: board.turn(),
    lastMove,
  };
}
