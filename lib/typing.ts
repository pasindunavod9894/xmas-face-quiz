// Letter-box typing as a pure reducer: what the player typed, and where the cursor is.
// Hint letters are NOT stored here: they are laid over the typed letters when shown and sent,
// so a hint always wins and the cursor simply skips hint boxes.

export type TypingState = { typed: string[]; cursor: number };

export type TypingAction =
  | { type: "char"; ch: string; locked: Set<number> }
  | { type: "back"; locked: Set<number> }
  | { type: "move"; dir: 1 | -1; locked: Set<number> }
  | { type: "tap"; index: number; locked: Set<number> };

const LETTER = /[\p{L}\p{N}]/u;
const norm = (c: string) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().charAt(0);

/** First box at or after `from` (or before, with dir -1) that is not a hint; -1 if none. */
export function freeIndex(n: number, locked: Set<number>, from: number, dir: 1 | -1): number {
  for (let i = from; i >= 0 && i < n; i += dir) if (!locked.has(i)) return i;
  return -1;
}

/** If a hint landed on the cursor, move it to the next free box (or the previous one at the end). */
export function resolveCursor(state: TypingState, locked: Set<number>): number {
  const n = state.typed.length;
  if (!locked.has(state.cursor)) return state.cursor;
  const f = freeIndex(n, locked, state.cursor, 1);
  return f !== -1 ? f : Math.max(0, freeIndex(n, locked, state.cursor, -1));
}

/** Typed letters with the hints laid over them: what the boxes show and what gets sent. */
export function overlayHints(typed: string[], hints: Record<number, string>): string[] {
  return typed.map((c, i) => hints[i] ?? c);
}

export function initTyping(n: number, saved: string[], hints: Record<number, string>): TypingState {
  const typed = Array.from({ length: n }, (_, i) => saved[i] ?? "");
  const locked = new Set(Object.keys(hints).map(Number));
  const shown = overlayHints(typed, hints);
  const empty = shown.findIndex((c, i) => !c && !locked.has(i));
  return { typed, cursor: empty !== -1 ? empty : Math.max(0, freeIndex(n, locked, 0, 1)) };
}

export function typingReducer(state: TypingState, action: TypingAction): TypingState {
  const n = state.typed.length;
  const cursor = resolveCursor(state, action.locked);
  switch (action.type) {
    case "char": {
      if (!LETTER.test(action.ch) || action.locked.has(cursor)) return state;
      const typed = [...state.typed];
      typed[cursor] = norm(action.ch);
      const next = freeIndex(n, action.locked, cursor + 1, 1);
      return { typed, cursor: next !== -1 ? next : cursor };
    }
    case "back": {
      const target = state.typed[cursor] && !action.locked.has(cursor) ? cursor : freeIndex(n, action.locked, cursor - 1, -1);
      if (target < 0) return { ...state, cursor };
      const typed = [...state.typed];
      typed[target] = "";
      return { typed, cursor: target };
    }
    case "move": {
      const f = freeIndex(n, action.locked, cursor + action.dir, action.dir);
      return { ...state, cursor: f !== -1 ? f : cursor };
    }
    case "tap":
      return action.locked.has(action.index) || action.index < 0 || action.index >= n ? state : { ...state, cursor: action.index };
  }
}
