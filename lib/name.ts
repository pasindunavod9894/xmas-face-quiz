// Name handling: turns an official answer into letter boxes, plans hints,
// and compares what a player typed. Pure functions, no I/O.

/** One cell in the name grid: a letter box ("L") or a fixed character ("F"). */
export type Cell = { k: "L" } | { k: "F"; c: string };
/** A name is a list of words; each word is a list of cells. */
export type Pattern = Cell[][];

const LETTER = /[\p{L}\p{N}]/u;

/** Uppercase and strip accents, so "é" matches "E". */
export function normChar(c: string): string {
  return c.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
}

/** Build the box pattern and the expected (normalised) letter for every box. */
export function buildPattern(answer: string): { pattern: Pattern; letters: string[] } {
  const words = answer.trim().split(/\s+/).filter(Boolean);
  const pattern: Pattern = [];
  const letters: string[] = [];
  for (const word of words) {
    const cells: Cell[] = [];
    for (const ch of Array.from(word)) {
      if (LETTER.test(ch)) {
        cells.push({ k: "L" });
        letters.push(normChar(ch));
      } else {
        cells.push({ k: "F", c: ch });
      }
    }
    pattern.push(cells);
  }
  return { pattern, letters };
}

export function letterCount(pattern: Pattern): number {
  return pattern.reduce((n, w) => n + w.filter((c) => c.k === "L").length, 0);
}

/** Global letter index of the first letter box of each word. */
export function firstLetterIndexes(pattern: Pattern): number[] {
  const out: number[] = [];
  let i = 0;
  for (const word of pattern) {
    let first = -1;
    for (const cell of word) {
      if (cell.k === "L") {
        if (first === -1) first = i;
        i++;
      }
    }
    if (first !== -1) out.push(first);
  }
  return out;
}

/** 40% of letters (rounded down), at least 1, and always at least 2 letters left hidden. */
export function hintBudget(n: number): number {
  if (n <= 2) return 0;
  return Math.min(Math.max(1, Math.floor(n * 0.4)), n - 2);
}

/** Hint waves appear when this share of the round has gone: 45% and 70% (so they scale with 30, 45 or 60 s rounds). */
export const HINT_AT = [0.45, 0.7] as const;

/** Letter indexes of each hint wave, and when each wave appears (server time, ms). Stored with the round. */
export type HintPlan = { waves: number[][]; at: number[] };

/**
 * Plan the two hint waves (letter indexes).
 * Wave 1: first letter of each word (within budget). Wave 2: the rest of the budget, at random.
 */
export function planHints(pattern: Pattern, rand: () => number = Math.random): number[][] {
  const n = letterCount(pattern);
  const budget = hintBudget(n);
  const wave1 = firstLetterIndexes(pattern).slice(0, budget);
  const rest = budget - wave1.length;
  const pool = Array.from({ length: n }, (_, i) => i).filter((i) => !wave1.includes(i));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const wave2 = pool.slice(0, rest);
  return [wave1, wave2].map((w) => [...w].sort((a, b) => a - b));
}

/** When each hint wave appears for a round running from `startedAtMs` to `endsAtMs`. */
export function hintTimes(startedAtMs: number, endsAtMs: number): number[] {
  return HINT_AT.map((f) => Math.round(startedAtMs + f * (endsAtMs - startedAtMs)));
}

/** A stored hint plan. Rounds made by older versions stored only the waves, shown 15, 10 and 5 s before the end. */
export function readHintPlan(stored: unknown, endsAtMs: number): HintPlan {
  if (Array.isArray(stored)) {
    const waves = stored as number[][];
    return { waves, at: waves.map((_, w) => endsAtMs - [15000, 10000, 5000][w]) };
  }
  return stored as HintPlan;
}

/** Hint letters already visible at `now` (server time). Returns { letterIndex: letter }. */
export function revealedHints(plan: HintPlan, letters: string[], nowMs: number): Record<number, string> {
  const out: Record<number, string> = {};
  plan.waves.forEach((wave, w) => {
    if (nowMs >= plan.at[w]) {
      for (const idx of wave) out[idx] = letters[idx];
    }
  });
  return out;
}

/** Clean a typed answer from a phone: one normalised character (or "") per letter box. */
export function sanitizeTyped(input: unknown, n: number): string[] {
  const arr = Array.isArray(input) ? input : [];
  return Array.from({ length: n }, (_, i) => {
    const v = typeof arr[i] === "string" ? (arr[i] as string) : "";
    const ch = Array.from(v.trim())[0] ?? "";
    return ch && LETTER.test(ch) ? normChar(ch) : "";
  });
}

/**
 * filled = boxes the player typed in, mismatches = boxes that are wrong or empty,
 * correct = boxes the player typed right, toType = boxes the player had to type (not hints).
 */
export type Comparison = { filled: number; mismatches: number; correct: number; toType: number };

/** `given` = hint positions: letters there were filled in by the game, not typed by the player. */
export function compareTyped(typed: string[], letters: string[], given: Set<number> = new Set()): Comparison {
  let filled = 0;
  let mismatches = 0;
  let correct = 0;
  let toType = 0;
  letters.forEach((expected, i) => {
    const t = typed[i] ?? "";
    const hint = given.has(i);
    if (!hint) toType++;
    if (t && !hint) filled++;
    if (t === expected && !hint) correct++;
    if (t !== expected) mismatches++;
  });
  return { filled, mismatches, correct, toType };
}

/** Display a typed answer back in the shape of the name, e.g. "LEONARDO DI_APRIO". */
export function typedToText(pattern: Pattern, typed: string[]): string {
  let i = 0;
  return pattern
    .map((word) =>
      word.map((c) => (c.k === "F" ? c.c : typed[i++] || "_")).join(""),
    )
    .join(" ");
}
