// Points and leaderboard. Pure functions, no I/O.
import { compareTyped } from "./name";

export type Result = "correct" | "close" | "wrong" | "blank";

/** Correct answer = 100 + 900 × (time left ÷ round length), rounded. */
export function speedPoints(msLeft: number, roundMs: number): number {
  const f = Math.min(1, Math.max(0, msLeft / roundMs));
  return Math.round(100 + 900 * f);
}

/**
 * correct = every box right; close = partly right (partial credit, if the host has it on);
 * wrong = no typed letter right (WRONG_POINTS, a point for trying); blank = nothing typed (0).
 */
/** A fully wrong answer still scores this much: a reward for trying. Typing nothing scores 0. */
export const WRONG_POINTS = 1;

export function evaluate(opts: {
  typed: string[];
  letters: string[];
  msLeft: number;
  roundMs: number;
  closeRule: boolean; // partial credit on/off
  accepted: boolean;
  hintIndexes?: number[]; // hint boxes the player could see; an answer made only of hints is "blank"
}): { result: Result; points: number } {
  const { typed, letters, msLeft, roundMs, closeRule, accepted, hintIndexes = [] } = opts;
  const full = speedPoints(msLeft, roundMs);
  if (accepted) return { result: "correct", points: full };
  const { filled, mismatches, correct, toType } = compareTyped(typed, letters, new Set(hintIndexes));
  if (filled === 0) return { result: "blank", points: 0 };
  // Every box the player had to type is right (hint boxes show the right letter anyway).
  if (mismatches === 0 || correct === toType) return { result: "correct", points: full };
  // Partial credit ("close"): full points × share of the boxes the player had to type that they got right.
  if (closeRule && correct > 0 && toType > 0) {
    return { result: "close", points: Math.round((full * correct) / toType) };
  }
  return { result: "wrong", points: WRONG_POINTS };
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
  teamId: string | null;
  team: string | null; // team name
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
  players: { id: string; name: string; teamId?: string | null; team?: string | null }[],
  answers: ScoredAnswer[],
  roundMs: number,
  suddenDeathWinner?: string | null,
): LeaderRow[] {
  const rows = new Map<string, LeaderRow>();
  for (const p of players) {
    rows.set(p.id, {
      playerId: p.id,
      name: p.name,
      teamId: p.teamId ?? null,
      team: p.team ?? null,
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

export type TeamRow = {
  teamId: string;
  name: string;
  members: number;
  totalPoints: number;
  /** Sum over rounds of (team points that round ÷ members who answered that round). */
  score: number;
  /** Sum over rounds of (correct answers ÷ members who answered): the tie-break. */
  correct: number;
  rank: number; // shared ranks: 1, 2, 2, 4 …
};

/** One answer for the team board. Only answers with something typed (not blank) count. */
export type TeamAnswer = { playerId: string; roundId: string; result: Result | null; points: number };

/**
 * Team ranking, round by round: each round the team scores its points ÷ the members who answered that round
 * (typed at least one letter, right or wrong). Members who sat a round out are not counted in that round, so
 * team size, late arrivals and early leavers don't matter. The team score is the sum over rounds.
 * Ties: more correct answers per answering member (summed the same way), otherwise shared.
 * Only players on the board with a team count (so removed players and team-less players are left out).
 */
export function buildTeamBoard(board: LeaderRow[], answers: TeamAnswer[]): TeamRow[] {
  const teams = new Map<string, TeamRow>();
  const teamOf = new Map<string, string>();
  for (const r of board) {
    if (!r.teamId) continue;
    teamOf.set(r.playerId, r.teamId);
    const t =
      teams.get(r.teamId) ??
      { teamId: r.teamId, name: r.team ?? "Team", members: 0, totalPoints: 0, score: 0, correct: 0, rank: 0 };
    t.members += 1;
    t.totalPoints += r.points;
    teams.set(r.teamId, t);
  }
  // Per round and team: points, members who answered, correct answers.
  const perRound = new Map<string, { teamId: string; points: number; answered: number; correct: number }>();
  for (const a of answers) {
    const teamId = teamOf.get(a.playerId);
    if (!teamId || !a.result || a.result === "blank") continue;
    const key = `${a.roundId}|${teamId}`;
    const g = perRound.get(key) ?? { teamId, points: 0, answered: 0, correct: 0 };
    g.points += a.points;
    g.answered += 1;
    if (a.result === "correct" || a.result === "close") g.correct += 1;
    perRound.set(key, g);
  }
  for (const g of perRound.values()) {
    const t = teams.get(g.teamId)!;
    t.score += g.points / g.answered;
    t.correct += g.correct / g.answered;
  }
  const list = [...teams.values()];
  // Compare on rounded values so floating-point noise never breaks a real tie.
  const r2 = (n: number) => Math.round(n * 100);
  const cmp = (a: TeamRow, b: TeamRow) => r2(b.score) - r2(a.score) || r2(b.correct) - r2(a.correct);
  list.sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
  list.forEach((t, i) => {
    t.rank = i > 0 && cmp(list[i - 1], t) === 0 ? list[i - 1].rank : i + 1;
  });
  return list;
}

/**
 * Players sharing 1st place (only meaningful when 2 or more, and they got at least one answer right:
 * a tie made only of points for trying is no reason for sudden death).
 */
export function tiedForFirst(board: LeaderRow[]): LeaderRow[] {
  const top = board.filter((r) => r.rank === 1);
  return top.length > 1 && top[0].correct > 0 ? top : [];
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
