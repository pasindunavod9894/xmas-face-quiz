// Points and leaderboard. Pure functions, no I/O.
import { compareTyped } from "./name";

export type Result = "correct" | "close" | "wrong" | "blank";

/** Correct answer = 100 + 900 × (time left ÷ round length), rounded. */
export function speedPoints(msLeft: number, roundMs: number): number {
  const f = Math.min(1, Math.max(0, msLeft / roundMs));
  return Math.round(100 + 900 * f);
}

/** "Close" = exactly one wrong or empty box, only for names of 8+ letters. */
export const CLOSE_MIN_LETTERS = 8;

export function evaluate(opts: {
  typed: string[];
  letters: string[];
  msLeft: number;
  roundMs: number;
  closeRule: boolean;
  accepted: boolean;
  hintIndexes?: number[]; // boxes the game filled in; an answer made only of hints is "blank"
}): { result: Result; points: number } {
  const { typed, letters, msLeft, roundMs, closeRule, accepted, hintIndexes = [] } = opts;
  const full = speedPoints(msLeft, roundMs);
  if (accepted) return { result: "correct", points: full };
  const { filled, mismatches } = compareTyped(typed, letters, new Set(hintIndexes));
  if (filled === 0) return { result: "blank", points: 0 };
  if (mismatches === 0) return { result: "correct", points: full };
  if (closeRule && letters.length >= CLOSE_MIN_LETTERS && mismatches === 1) {
    return { result: "close", points: Math.round(full / 2) };
  }
  return { result: "wrong", points: 0 };
}

export type ScoredAnswer = {
  playerId: string;
  result: Result | null;
  points: number;
  msLeft: number;
};

export type LeaderRow = {
  playerId: string;
  name: string;
  points: number;
  correct: number; // correct + close answers
  totalTimeMs: number; // time spent on correct answers
  fastestMs: number | null; // fastest correct answer
  rank: number; // shared ranks: 1, 2, 2, 4 …
};

/**
 * Ranking order:
 * 1. points, 2. more correct answers, 3. less total time on correct answers,
 * 4. fastest single correct answer, 5. otherwise the rank is shared.
 * `suddenDeathWinner` (if any, and tied for 1st) is moved to sole 1st place.
 */
export function buildLeaderboard(
  players: { id: string; name: string }[],
  answers: ScoredAnswer[],
  roundMs: number,
  suddenDeathWinner?: string | null,
): LeaderRow[] {
  const rows = new Map<string, LeaderRow>();
  for (const p of players) {
    rows.set(p.id, {
      playerId: p.id,
      name: p.name,
      points: 0,
      correct: 0,
      totalTimeMs: 0,
      fastestMs: null,
      rank: 0,
    });
  }
  for (const a of answers) {
    const r = rows.get(a.playerId);
    if (!r || !a.result) continue;
    r.points += a.points;
    if (a.result === "correct" || a.result === "close") {
      const t = roundMs - a.msLeft;
      r.correct += 1;
      r.totalTimeMs += t;
      r.fastestMs = r.fastestMs === null ? t : Math.min(r.fastestMs, t);
    }
  }
  // Players with no correct answer have no fastest time: they sort after everyone who has one,
  // and tie with each other (never compute Infinity - Infinity, which is NaN).
  const fastCmp = (a: LeaderRow, b: LeaderRow) =>
    a.fastestMs === b.fastestMs ? 0 : a.fastestMs === null ? 1 : b.fastestMs === null ? -1 : a.fastestMs - b.fastestMs;
  const cmp = (a: LeaderRow, b: LeaderRow) =>
    b.points - a.points || b.correct - a.correct || a.totalTimeMs - b.totalTimeMs || fastCmp(a, b);
  const list = [...rows.values()].sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  list.forEach((r, i) => {
    r.rank = i > 0 && cmp(list[i - 1], r) === 0 ? list[i - 1].rank : i + 1;
  });
  if (suddenDeathWinner) {
    const w = list.find((r) => r.playerId === suddenDeathWinner);
    if (w && w.rank === 1) {
      for (const r of list) if (r.rank === 1 && r !== w) r.rank = 2;
      list.splice(list.indexOf(w), 1);
      list.unshift(w);
    }
  }
  return list;
}

/** Players sharing 1st place (only meaningful when 2 or more, and they have points). */
export function tiedForFirst(board: LeaderRow[]): LeaderRow[] {
  const top = board.filter((r) => r.rank === 1);
  return top.length > 1 && top[0].points > 0 ? top : [];
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
