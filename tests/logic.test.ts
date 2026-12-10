// Run with: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPattern,
  hintBudget,
  hintTimes,
  planHints,
  readHintPlan,
  revealedHints,
  sanitizeTyped,
  typedToText,
} from "../lib/name";
import { initTyping, overlayHints, resolveCursor, typingReducer } from "../lib/typing";
import { buildLeaderboard, buildTeamBoard, evaluate, ordinal, speedPoints, tiedForFirst, type TeamAnswer } from "../lib/scoring";

test("pattern: words, punctuation and accents", () => {
  const a = buildPattern("Leonardo DiCaprio");
  assert.equal(a.letters.length, 16);
  assert.equal(a.pattern.length, 2);
  const b = buildPattern("Jay-Z");
  assert.deepEqual(b.pattern[0].map((c) => (c.k === "F" ? c.c : "L")), ["L", "L", "L", "-", "L"]);
  assert.deepEqual(buildPattern("Beyoncé").letters.join(""), "BEYONCE");
  const c = buildPattern("  J.K.   Rowling ");
  assert.equal(c.pattern.length, 2);
  assert.equal(c.letters.join(""), "JKROWLING");
});

test("hint budget: 40%, min 1, at least 2 hidden", () => {
  assert.equal(hintBudget(16), 6);
  assert.equal(hintBudget(15), 6);
  assert.equal(hintBudget(5), 2);
  assert.equal(hintBudget(3), 1);
  assert.equal(hintBudget(2), 0);
  assert.equal(hintBudget(4), 1);
});

test("hint plan: Leonardo DiCaprio = 2 + 4, first letters first", () => {
  const { pattern } = buildPattern("Leonardo DiCaprio");
  const plan = planHints(pattern, () => 0.5);
  assert.equal(plan.length, 2);
  assert.deepEqual(plan[0], [0, 8]);
  assert.equal(plan[1].length, 4);
  assert.equal(new Set(plan.flat()).size, 6);
});

test("hint plan: more words than budget", () => {
  const { pattern } = buildPattern("A B C D E"); // 5 letters, budget 2
  const plan = planHints(pattern);
  assert.deepEqual(plan[0], [0, 1]);
  assert.equal(plan[1].length, 0);
});

test("hints appear at 45% and 70% of the round, whatever its length", () => {
  const { pattern, letters } = buildPattern("Leonardo DiCaprio");
  const waves = planHints(pattern, () => 0.1);
  const start = 100_000;
  assert.deepEqual(hintTimes(start, start + 30_000), [start + 13_500, start + 21_000]);
  assert.deepEqual(hintTimes(start, start + 45_000), [start + 20_250, start + 31_500]);
  const plan = { waves, at: hintTimes(start, start + 60_000) }; // 60 s: at 27 s and 42 s
  assert.equal(Object.keys(revealedHints(plan, letters, start + 26_999)).length, 0);
  assert.deepEqual(revealedHints(plan, letters, start + 27_000), { 0: "L", 8: "D" });
  assert.equal(Object.keys(revealedHints(plan, letters, start + 41_999)).length, 2);
  assert.equal(Object.keys(revealedHints(plan, letters, start + 42_000)).length, 6);
  assert.equal(Object.keys(revealedHints(plan, letters, start + 60_000)).length, 6);
});

test("older rounds (waves only) keep their 15 / 10 / 5 s hints", () => {
  const plan = readHintPlan([[0], [1], [2]], 50_000);
  assert.deepEqual(plan.at, [35_000, 40_000, 45_000]);
});

test("sanitize typed input", () => {
  assert.deepEqual(sanitizeTyped(["a", "é", "", "!", 5, "xy"], 6), ["A", "E", "", "", "", "X"]);
  assert.deepEqual(sanitizeTyped("nope", 2), ["", ""]);
});

test("points", () => {
  assert.equal(speedPoints(28000, 30000), 940);
  assert.equal(speedPoints(16000, 30000), 580);
  assert.equal(speedPoints(8000, 30000), 340);
  assert.equal(speedPoints(0, 30000), 100);
  assert.equal(speedPoints(-5, 30000), 100);
});

test("evaluate: correct, close, wrong, blank, accepted", () => {
  const { letters } = buildPattern("Leonardo DiCaprio");
  const base = { letters, msLeft: 16000, roundMs: 30000, closeRule: true, accepted: false };
  assert.deepEqual(evaluate({ ...base, typed: [...letters] }), { result: "correct", points: 580 });
  const typo = [...letters];
  typo[3] = "X";
  // Partial credit: 15 of 16 right = 580 × 15/16
  assert.deepEqual(evaluate({ ...base, typed: typo }), { result: "close", points: 544 });
  assert.equal(evaluate({ ...base, typed: typo, closeRule: false }).result, "wrong");
  const two = [...typo];
  two[4] = "X";
  assert.deepEqual(evaluate({ ...base, typed: two }), { result: "close", points: 508 });
  // Half the name typed (first word only) = 8/16 = half points
  const half = letters.map((c, i) => (i < 8 ? c : ""));
  assert.deepEqual(evaluate({ ...base, typed: half }), { result: "close", points: 290 });
  // Visible hints don't count: 2 hints + 7 of the other 14 typed right = 580 × 7/14
  const halfHints = letters.map((c, i) => (i < 8 ? c : ""));
  assert.deepEqual(evaluate({ ...base, typed: halfHints, hintIndexes: [0, 8] }).points, 290);
  // Every non-hint box right, a stray letter under a hint box = still correct
  const underHint = [...letters];
  underHint[8] = "X";
  assert.deepEqual(evaluate({ ...base, typed: underHint, hintIndexes: [0, 8] }), { result: "correct", points: 580 });
  // Nothing typed right = wrong
  assert.deepEqual(evaluate({ ...base, typed: letters.map(() => "X") }), { result: "wrong", points: 1 }, "1 point for trying");
  assert.deepEqual(evaluate({ ...base, typed: letters.map(() => "") }), { result: "blank", points: 0 });
  assert.deepEqual(evaluate({ ...base, typed: two, accepted: true }), { result: "correct", points: 580 });
  // Only hint letters in the boxes (player typed nothing) = blank, not wrong
  const hintsOnly = letters.map((c, i) => ([0, 8].includes(i) ? c : ""));
  assert.deepEqual(evaluate({ ...base, typed: hintsOnly, hintIndexes: [0, 8] }), { result: "blank", points: 0 });
  // Hints plus a typed letter = a real (wrong) answer
  const hintsPlus = [...hintsOnly];
  hintsPlus[1] = "Q";
  assert.equal(evaluate({ ...base, typed: hintsPlus, hintIndexes: [0, 8] }).result, "wrong");
  // short names get partial credit too: 4 of 5 = 580 × 4/5
  const short = buildPattern("Messi").letters;
  const s = [...short];
  s[0] = "X";
  assert.deepEqual(evaluate({ ...base, letters: short, typed: s }), { result: "close", points: 464 });
});

test("leaderboard tie-breaks and shared ranks", () => {
  const players = ["A", "B", "C", "D", "E"].map((n) => ({ id: n, name: n }));
  const R = 30000;
  const ans = (playerId: string, msLeft: number, result: "correct" | "wrong" = "correct") => ({
    playerId,
    msLeft,
    result,
    points: result === "correct" ? speedPoints(msLeft, R) : 0,
  });
  // A and B both 940 total but A has 2 correct answers; C == D exactly
  const answers = [
    ans("A", 15000), // 550
    ans("A", 3000), // 190 -> A total 740
    ans("B", 21000), // 730
    ans("B", 0, "wrong"),
    ans("C", 12000), // 460
    ans("D", 12000), // 460
  ];
  // tweak A to tie B on points
  answers[1] = { ...answers[1], points: 180 }; // A = 730
  const board = buildLeaderboard(players, answers, R);
  assert.deepEqual(board.map((r) => r.playerId), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(board.map((r) => r.rank), [1, 2, 3, 3, 5]);
  assert.equal(tiedForFirst(board).length, 0);
});

test("tie for first and sudden death", () => {
  const players = [
    { id: "A", name: "Ann" },
    { id: "B", name: "Ben" },
    { id: "C", name: "Cat" },
  ];
  const answers = [
    { playerId: "A", msLeft: 15000, result: "correct" as const, points: 550 },
    { playerId: "B", msLeft: 15000, result: "correct" as const, points: 550 },
  ];
  const board = buildLeaderboard(players, answers, 30000);
  assert.deepEqual(board.map((r) => r.rank), [1, 1, 3]);
  assert.equal(tiedForFirst(board).length, 2);
  const after = buildLeaderboard(players, answers, 30000, "B");
  assert.deepEqual(after.map((r) => [r.playerId, r.rank]), [["B", 1], ["A", 2], ["C", 3]]);
});

test("players with no correct answers share their rank", () => {
  const players = ["A", "B", "C"].map((n) => ({ id: n, name: n }));
  const board = buildLeaderboard(
    players,
    [
      { playerId: "A", msLeft: 18000, result: "correct", points: 640 },
      { playerId: "B", msLeft: 0, result: "wrong", points: 0 },
    ],
    30000,
  );
  assert.deepEqual(board.map((r) => [r.playerId, r.rank]), [["A", 1], ["B", 2], ["C", 2]]);
  // A correct answer worth 0 extra still beats no correct answer on the "more correct" rule
  const b2 = buildLeaderboard(players, [{ playerId: "C", msLeft: 0, result: "close", points: 0 }], 30000);
  assert.deepEqual(b2.map((r) => [r.playerId, r.rank]), [["C", 1], ["A", 2], ["B", 2]]);
});

test("team board: round by round, points ÷ members who answered that round", () => {
  const players = [
    { id: "A", name: "Ann", teamId: "big", team: "Big" },
    { id: "B", name: "Ben", teamId: "big", team: "Big" },
    { id: "C", name: "Cat", teamId: "big", team: "Big" },
    { id: "D", name: "Dan", teamId: "small", team: "Small" },
    { id: "F", name: "Fay" }, // no team: not on the team board
  ];
  const a = (playerId: string, roundId: string, points: number, result: TeamAnswer["result"] = "correct") => ({ playerId, roundId, result, points });
  const answers: TeamAnswer[] = [
    // Round 1: Ann 600, Ben wrong (counts, 0), Cat sat it out → Big (600 + 0) ÷ 2 = 300. Dan 500 → Small 500.
    a("A", "r1", 600),
    a("B", "r1", 0, "wrong"),
    a("D", "r1", 500),
    // Round 2: Cat 900, Ann typed nothing (blank: ignored), Ben no answer → Big 900 ÷ 1 = 900. Dan sat it out → Small 0.
    a("C", "r2", 900),
    a("A", "r2", 0, "blank"),
    a("F", "r2", 999),
  ];
  const board = buildLeaderboard(players, answers.map((x) => ({ ...x, msLeft: 10000 })), 30000);
  assert.equal(board.find((r) => r.playerId === "A")?.team, "Big");
  const teams = buildTeamBoard(board, answers);
  assert.deepEqual(
    teams.map((t) => [t.name, t.members, t.totalPoints, t.score, t.rank]),
    [
      ["Big", 3, 1500, 1200, 1],
      ["Small", 1, 500, 500, 2],
    ],
  );
  // Correct share per round is the tie-break: Big = 1/2 + 1/1
  assert.equal(teams[0].correct, 1.5);

  // Equal scores and equal correct shares share a rank
  const tied = [
    { id: "X", name: "X", teamId: "t1", team: "T1" },
    { id: "Y", name: "Y", teamId: "t2", team: "T2" },
    { id: "Z", name: "Z", teamId: "t2", team: "T2" },
  ];
  const tAnswers = [a("X", "r1", 400), a("Y", "r1", 500), a("Z", "r1", 300)];
  const shared = buildTeamBoard(buildLeaderboard(tied, tAnswers.map((x) => ({ ...x, msLeft: 0 })), 30000), tAnswers);
  assert.deepEqual(shared.map((t) => [t.score, t.rank]), [[400, 1], [400, 1]]);
});

test("helpers", () => {
  assert.equal(ordinal(1), "1st");
  assert.equal(ordinal(2), "2nd");
  assert.equal(ordinal(13), "13th");
  assert.equal(ordinal(22), "22nd");
  const { pattern } = buildPattern("Jay-Z");
  assert.equal(typedToText(pattern, ["J", "A", "", "Z"]), "JA_-Z");
});

test("typing: type, skip hint boxes, backspace, hints arrive mid-typing", () => {
  // "Jay-Z" → 4 letter boxes. No hints yet.
  let none = new Set<number>();
  let st = initTyping(4, [], {});
  assert.equal(st.cursor, 0);
  for (const ch of ["j", "á", "!"]) st = typingReducer(st, { type: "char", ch, locked: none });
  assert.deepEqual(st.typed, ["J", "A", "", ""], "accents stripped, symbols ignored");
  assert.equal(st.cursor, 2);
  st = typingReducer(st, { type: "back", locked: none });
  assert.deepEqual(st.typed, ["J", "", "", ""]);
  assert.equal(st.cursor, 1);
  // A hint lands on box 1 (where the cursor is): cursor moves on, typing skips it
  const hints = { 1: "A" };
  const locked = new Set([1]);
  assert.equal(resolveCursor(st, locked), 2);
  st = typingReducer(st, { type: "char", ch: "y", locked });
  st = typingReducer(st, { type: "char", ch: "z", locked });
  assert.deepEqual(overlayHints(st.typed, hints), ["J", "A", "Y", "Z"]);
  // Backspace twice from the end clears Z, then Y; a third skips the hint box and clears J
  st = typingReducer(st, { type: "back", locked });
  st = typingReducer(st, { type: "back", locked });
  st = typingReducer(st, { type: "back", locked });
  assert.deepEqual(overlayHints(st.typed, hints), ["", "A", "", ""]);
  assert.equal(st.cursor, 0);
  // Tapping a hint box does nothing; arrows skip hint boxes
  assert.equal(typingReducer(st, { type: "tap", index: 1, locked }).cursor, 0);
  assert.equal(typingReducer(st, { type: "move", dir: 1, locked }).cursor, 2);
  // Resuming with a saved draft starts at the first empty box
  none = new Set();
  assert.equal(initTyping(4, ["J", "A"], {}).cursor, 2);
  assert.equal(initTyping(4, ["J"], { 1: "A" }).cursor, 2);
});

test("typing: tap a box in the second word and fill from there", () => {
  // "Jay Zee": boxes 0–2 are the first word, 3–5 the second
  const none = new Set<number>();
  let st = initTyping(6, [], {});
  st = typingReducer(st, { type: "tap", index: 3, locked: none });
  for (const ch of "ZEE") st = typingReducer(st, { type: "char", ch, locked: none });
  assert.deepEqual(st.typed, ["", "", "", "Z", "E", "E"]);
  // then go back and fill the first word
  st = typingReducer(st, { type: "tap", index: 0, locked: none });
  for (const ch of "jay") st = typingReducer(st, { type: "char", ch, locked: none });
  assert.deepEqual(st.typed, ["J", "A", "Y", "Z", "E", "E"]);
  // fix one letter in the middle of the second word
  st = typingReducer(st, { type: "tap", index: 4, locked: none });
  st = typingReducer(st, { type: "char", ch: "x", locked: none });
  assert.deepEqual(st.typed, ["J", "A", "Y", "Z", "X", "E"]);
});
