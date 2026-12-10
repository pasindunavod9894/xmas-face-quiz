// Server-side game logic: reading state, scoring rounds, building what each screen sees.
import { db } from "./supabase";
import { letterCount, readHintPlan, revealedHints, typedToText, type HintPlan, type Pattern } from "./name";
import { buildLeaderboard, buildTeamBoard, evaluate, tiedForFirst, type LeaderRow, type Result, type TeamRow } from "./scoring";
import type { AdminState, Crop, Phase, PlayerState, RoundInfo, ScreenState } from "./types";

/** Answers are accepted for this long after the timer hits zero (network lag). */
export const GRACE_MS = 2000;
/** "Get ready" countdown before typing starts. */
export const READY_MS = 3000;

export type SessionRow = {
  id: string;
  join_code: string;
  phase: "lobby" | "question" | "final";
  round_index: number;
  current_round_id: string | null;
  round_started_at: string | null;
  round_ends_at: string | null;
  round_seconds: number;
  close_rule: boolean;
  active: boolean;
};

export type RoundRow = {
  id: string;
  session_id: string;
  round_index: number;
  face_id: string | null;
  answer_text: string;
  pattern: Pattern;
  letters: string[];
  hint_plan: HintPlan | number[][]; // read it with readHintPlan (older rounds stored only the waves)
  started_at: string;
  ends_at: string;
  sudden_death: boolean;
  eligible: string[] | null;
  scored_at: string | null;
};

export type PlayerRow = {
  id: string;
  session_id: string;
  display_name: string;
  name_key: string;
  team_id: string | null;
  device_token: string | null;
  kicked: boolean;
  joined_at: string;
};

export type TeamDbRow = {
  id: string;
  name: string;
  name_key: string;
  code: string;
  created_at: string;
};

export type AnswerRow = {
  id: string;
  round_id: string;
  player_id: string;
  draft: string[] | null;
  final: string[] | null;
  submitted_at: string | null;
  ms_left: number | null;
  result: Result | null;
  points: number;
  accepted: boolean;
};

export type FaceRow = {
  id: string;
  answer: string;
  image_path: string;
  image_url: string;
  img_w: number;
  img_h: number;
  eyes_crop: Crop;
  show_full_photo: boolean;
  sort_order: number;
};

/** Letters for join and team codes: no I or O, they look like 1 and 0. */
export const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ";

export function randomCode(length: number): string {
  return Array.from({ length }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
}

const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function cleanName(name: unknown): string {
  return typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
}

export async function getSession(code?: string | null): Promise<SessionRow | null> {
  let q = db().from("sessions").select("*").eq("active", true);
  if (code) q = q.eq("join_code", code.trim().toUpperCase());
  const rows = must(await q.order("created_at", { ascending: false }).limit(1));
  return (rows as SessionRow[])[0] ?? null;
}

export async function getRound(id: string | null): Promise<RoundRow | null> {
  if (!id) return null;
  return must(await db().from("rounds").select("*").eq("id", id).maybeSingle()) as RoundRow | null;
}

export async function getFaces(): Promise<FaceRow[]> {
  return must(
    await db()
      .from("faces")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true }),
  ) as FaceRow[];
}

export async function getRounds(sessionId: string): Promise<RoundRow[]> {
  return must(
    await db().from("rounds").select("*").eq("session_id", sessionId).order("created_at"),
  ) as RoundRow[];
}

/**
 * Faces and teams hardly change during a game, but every phone check needs them. These copies are kept for
 * STATIC_CACHE_MS so phones don't ask the database each time. Host pages and host actions always read fresh
 * data, and host changes clear the copies (other server instances catch up within STATIC_CACHE_MS).
 */
const STATIC_CACHE_MS = 10_000;
let facesCache: { at: number; rows: Promise<FaceRow[]> } | null = null;
let teamsCache: { at: number; rows: Promise<TeamDbRow[]> } | null = null;

function cached<T>(slot: { at: number; rows: Promise<T> } | null, load: () => Promise<T>, set: (v: { at: number; rows: Promise<T> } | null) => void) {
  const now = Date.now();
  if (slot && now - slot.at < STATIC_CACHE_MS && now >= slot.at) return slot.rows;
  const rows = load();
  const entry = { at: now, rows };
  set(entry);
  rows.catch(() => set(null));
  return rows;
}

export const getFacesCached = () => cached(facesCache, getFaces, (v) => (facesCache = v));
export const getTeamsCached = () => cached(teamsCache, getTeams, (v) => (teamsCache = v));
export function clearStaticCache() {
  facesCache = null;
  teamsCache = null;
}

export async function getTeams(): Promise<TeamDbRow[]> {
  return must(await db().from("teams").select("*").order("created_at", { ascending: true })) as TeamDbRow[];
}

export async function getTeamByCode(code: string): Promise<TeamDbRow | null> {
  const c = code.trim().toUpperCase();
  if (!c) return null;
  return must(await db().from("teams").select("*").eq("code", c).maybeSingle()) as TeamDbRow | null;
}

/** player id → team name (null when the player has no team, or it was deleted). */
function teamNames(players: PlayerRow[], teams: TeamDbRow[]): Map<string, string | null> {
  const byId = new Map(teams.map((t) => [t.id, t.name]));
  return new Map(players.map((p) => [p.id, (p.team_id && byId.get(p.team_id)) || null]));
}

/** Delete a player and their answers (answers are deleted first, for databases without cascades). */
export async function removePlayer(playerId: string): Promise<void> {
  const a = await db().from("answers").delete().eq("player_id", playerId);
  if (a.error) throw new Error(a.error.message);
  const p = await db().from("players").delete().eq("id", playerId);
  if (p.error) throw new Error(p.error.message);
}

export async function getPlayers(sessionId: string): Promise<PlayerRow[]> {
  return must(
    await db().from("players").select("*").eq("session_id", sessionId).order("joined_at"),
  ) as PlayerRow[];
}

export async function getAnswers(roundIds: string[]): Promise<AnswerRow[]> {
  if (roundIds.length === 0) return [];
  return must(await db().from("answers").select("*").in("round_id", roundIds)) as AnswerRow[];
}

/** Just the columns the leaderboards need (no typed letters): a fraction of the data of getAnswers. */
type ScoreAnswer = Pick<AnswerRow, "round_id" | "player_id" | "result" | "points" | "ms_left" | "submitted_at">;
async function getScoreAnswers(roundIds: string[]): Promise<ScoreAnswer[]> {
  if (roundIds.length === 0) return [];
  return must(
    await db().from("answers").select("round_id, player_id, result, points, ms_left, submitted_at").in("round_id", roundIds),
  ) as ScoreAnswer[];
}

export function derivePhase(session: SessionRow | null, round: RoundRow | null, now: number): Phase {
  if (!session) return "lobby";
  if (session.phase === "final") return "final";
  if (session.phase === "lobby" || !round) return "lobby";
  const s = t(round.started_at);
  const e = t(round.ends_at);
  if (now < s) return "ready";
  if (now < e) return "typing";
  if (now < e + GRACE_MS) return "closing";
  return "results";
}

/**
 * Score one answer. A locked-in answer keeps its time left; an unsubmitted draft counts with 0 s left.
 * Only the hints visible when the player locked in (or all of them, for a draft) are treated as given.
 */
export function scoreAnswer(session: SessionRow, round: RoundRow, a: AnswerRow) {
  const submitted = a.final !== null;
  const msLeft = submitted ? (a.ms_left ?? 0) : 0;
  const endsAt = t(round.ends_at);
  const seen = revealedHints(readHintPlan(round.hint_plan, endsAt), round.letters, endsAt - msLeft);
  const { result, points } = evaluate({
    typed: (a.final ?? a.draft ?? []) as string[],
    letters: round.letters,
    msLeft,
    roundMs: session.round_seconds * 1000,
    closeRule: session.close_rule,
    accepted: a.accepted,
    hintIndexes: Object.keys(seen).map(Number),
  });
  return { result, points, msLeft };
}

/**
 * Rounds this server instance has scored (or is scoring). When a round ends, every phone asks at about the same
 * moment: they all wait for one scoring run here instead of each scoring the round again.
 */
const scoring = new Map<string, Promise<RoundRow>>();

/**
 * Score a finished round once. Safe to call repeatedly and from several server instances at once: results are
 * deterministic, so a rare duplicate run writes the same values. `force` rescores (after a settings change).
 */
export async function ensureScored(session: SessionRow, round: RoundRow, force = false): Promise<RoundRow> {
  if (round.scored_at && !force) return round;
  if (Date.now() < t(round.ends_at) + GRACE_MS) return round;
  if (!force) {
    const running = scoring.get(round.id);
    if (running) return running;
  }
  const run = scoreRound(session, round, force);
  scoring.set(round.id, run);
  run.catch(() => scoring.delete(round.id));
  return run;
}

async function scoreRound(session: SessionRow, round: RoundRow, force: boolean): Promise<RoundRow> {
  const answers = await getAnswers([round.id]);
  if (answers.length > 0) {
    // One write for the whole round (not one per answer).
    // Sorted by id: if two server instances score the same round at once, they lock the rows in the same
    // order and one simply waits for the other (in random order they can deadlock).
    const rows = answers
      .map((a) => {
        const { result, points, msLeft } = scoreAnswer(session, round, a);
        return { id: a.id, round_id: a.round_id, player_id: a.player_id, result, points, ms_left: msLeft };
      })
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    must(await db().from("answers").upsert(rows, { onConflict: "id" }));
  }
  const scoredAt = new Date(Date.now()).toISOString();
  let q = db().from("rounds").update({ scored_at: scoredAt }).eq("id", round.id);
  if (!force) q = q.is("scored_at", null); // another instance may have finished first: keep its time
  must(await q);
  return { ...round, scored_at: scoredAt };
}

type BoardOpts = { excludeRoundId?: string; rounds?: RoundRow[]; players?: PlayerRow[]; teams?: TeamDbRow[] };

/** Individual leaderboard over all scored, non-sudden-death rounds (optionally leaving one round out). */
export async function loadLeaderboard(session: SessionRow, opts: BoardOpts = {}): Promise<LeaderRow[]> {
  return (await loadBoards(session, opts)).board;
}

type Boards = { board: LeaderRow[]; teamBoard: TeamRow[] };

/**
 * Leaderboards are kept for BOARD_CACHE_MS, so the many phones asking during results share one calculation
 * instead of each downloading every answer. The key holds everything a board depends on (rounds and when they
 * were scored, players, teams, round length), so a newly scored round, a join, a removal or a rename makes a
 * fresh board straight away. Only Accept changes scores without changing the key: it clears this cache, and
 * other server instances catch up within BOARD_CACHE_MS.
 */
const BOARD_CACHE_MS = 2000;
const boardCache = new Map<string, { at: number; boards: Promise<Boards> }>();

export function clearBoardCache() {
  boardCache.clear();
}

/** Individual and team leaderboards over the same rounds (sudden death never counts for teams). */
export async function loadBoards(session: SessionRow, opts: BoardOpts = {}): Promise<Boards> {
  const now = Date.now();
  const rounds = await Promise.all(
    (opts.rounds ?? (await getRounds(session.id))).map((r) =>
      !r.scored_at && now >= t(r.ends_at) + GRACE_MS ? ensureScored(session, r) : r,
    ),
  );
  const players = (opts.players ?? (await getPlayers(session.id))).filter((p) => !p.kicked);
  const teams = opts.teams ?? (await getTeams());
  const key = JSON.stringify([
    session.id,
    session.round_seconds,
    opts.excludeRoundId ?? null,
    rounds.map((r) => [r.id, r.scored_at, r.sudden_death]),
    players.map((p) => [p.id, p.display_name, p.team_id]),
    teams.map((t) => [t.id, t.name]),
  ]);
  for (const [k, v] of boardCache) if (now - v.at >= BOARD_CACHE_MS || now < v.at) boardCache.delete(k);
  const hit = boardCache.get(key);
  if (hit) return hit.boards;
  // Store the promise, so requests arriving while it is being worked out share it too.
  const boards = computeBoards(session, opts, rounds, players, teams);
  boardCache.set(key, { at: now, boards });
  boards.catch(() => boardCache.delete(key));
  return boards;
}

async function computeBoards(
  session: SessionRow,
  opts: BoardOpts,
  rounds: RoundRow[],
  players: PlayerRow[],
  teams: TeamDbRow[],
): Promise<Boards> {
  const teamById = new Map(teams.map((t) => [t.id, t.name]));
  const counted = rounds.filter((r) => !r.sudden_death && r.id !== opts.excludeRoundId);
  const answers = await getScoreAnswers(counted.map((r) => r.id));
  const sudden = rounds.filter((r) => r.sudden_death && r.scored_at).at(-1);
  let winner: string | null = null;
  if (sudden) {
    const sAnswers = (await getScoreAnswers([sudden.id]))
      .filter((a) => a.result === "correct" && a.submitted_at && (sudden.eligible ?? []).includes(a.player_id))
      .sort((a, b) => t(a.submitted_at) - t(b.submitted_at));
    winner = sAnswers[0]?.player_id ?? null;
  }
  const board = buildLeaderboard(
    players.map((p) => {
      const team = (p.team_id && teamById.get(p.team_id)) || null;
      return { id: p.id, name: p.display_name, teamId: team ? p.team_id : null, team };
    }),
    answers.map((a) => ({
      playerId: a.player_id,
      result: a.result,
      points: a.points,
      msLeft: a.ms_left ?? 0,
    })),
    session.round_seconds * 1000,
    winner,
  );
  const teamBoard = buildTeamBoard(
    board,
    answers.map((a) => ({ playerId: a.player_id, roundId: a.round_id, result: a.result, points: a.points })),
  );
  return { board, teamBoard };
}

function roundInfo(round: RoundRow, rounds: RoundRow[], now: number): RoundInfo {
  const hintPlan = readHintPlan(round.hint_plan, t(round.ends_at));
  const normalRounds = rounds.filter((r) => !r.sudden_death);
  return {
    id: round.id,
    number: round.sudden_death ? 0 : normalRounds.findIndex((r) => r.id === round.id) + 1,
    pattern: round.pattern,
    letterCount: letterCount(round.pattern),
    startedAt: t(round.started_at),
    endsAt: t(round.ends_at),
    hints: revealedHints(hintPlan, round.letters, now),
    hintAt: hintPlan.at,
    suddenDeath: round.sudden_death,
  };
}

function sessionInfo(s: SessionRow) {
  return { id: s.id, code: s.join_code, roundSeconds: s.round_seconds };
}

// ---------------------------------------------------------------- player phone

export async function playerState(code: string, token: string): Promise<PlayerState> {
  const now = Date.now();
  const session = await getSession(code);
  if (!session) {
    return { serverNow: now, phase: "lobby", session: null, me: null, round: null, myAnswer: null, results: null, error: "no-game" };
  }
  // Independent lookups run side by side: each database call is a network round trip.
  const [meRow, firstRound, teams] = await Promise.all([
    token
      ? db()
          .from("players")
          .select("*")
          .eq("session_id", session.id)
          .eq("device_token", token)
          .maybeSingle()
          .then((r) => (must(r) as PlayerRow | null) ?? null)
      : Promise.resolve(null),
    getRound(session.current_round_id),
    getTeamsCached(),
  ]);
  let round = firstRound;
  const phase = derivePhase(session, round, now);
  if (round && phase === "results") round = await ensureScored(session, round);
  const myTeam = (meRow?.team_id && teams.find((t) => t.id === meRow.team_id)?.name) || null;

  const base: PlayerState = {
    serverNow: now,
    phase,
    session: sessionInfo(session),
    me: meRow ? { id: meRow.id, name: meRow.display_name, team: myTeam, kicked: meRow.kicked } : null,
    round: null,
    myAnswer: null,
    results: null,
  };
  if (!meRow || meRow.kicked || !round || phase === "lobby") return base;

  const roundId = round.id;
  // The player list is only needed for sudden death names and the leaderboards: skip it while typing.
  const needPlayers = round.sudden_death || phase === "results" || phase === "final";
  const [rounds, players, mine] = await Promise.all([
    getRounds(session.id),
    needPlayers ? getPlayers(session.id) : Promise.resolve([] as PlayerRow[]),
    db()
      .from("answers")
      .select("*")
      .eq("round_id", roundId)
      .eq("player_id", meRow.id)
      .maybeSingle()
      .then((r) => must(r) as AnswerRow | null),
  ]);
  const info = roundInfo(round, rounds, now);
  const eligible = round.eligible ?? [];
  base.round = {
    ...info,
    canAnswer: !round.sudden_death || eligible.includes(meRow.id),
    eligibleNames: players.filter((p) => eligible.includes(p.id)).map((p) => p.display_name),
  };
  base.myAnswer = mine
    ? { letters: (mine.final ?? mine.draft ?? []) as string[], submitted: mine.final !== null }
    : { letters: [], submitted: false };

  if (phase === "results" || phase === "final") {
    const { board, teamBoard } = await loadBoards(session, { rounds, players, teams });
    const row = board.find((r) => r.playerId === meRow.id);
    base.results = {
      answer: round.answer_text,
      result: mine?.result ?? (phase === "results" ? "blank" : null),
      points: mine?.points ?? 0,
      typedText: mine ? typedToText(round.pattern, (mine.final ?? mine.draft ?? []) as string[]) : null,
      rank: row?.rank ?? null,
      totalPoints: row?.points ?? 0,
      playerCount: board.length,
      teamRank: (row?.teamId && teamBoard.find((t) => t.teamId === row.teamId)?.rank) || null,
      teamCount: teamBoard.length,
    };
  }
  return base;
}

// ---------------------------------------------------------------- big screen

export async function screenState(code?: string | null): Promise<ScreenState> {
  const now = Date.now();
  const session = await getSession(code);
  if (!session) {
    return {
      serverNow: now,
      phase: "lobby",
      session: null,
      players: [],
      teams: [],
      round: null,
      results: null,
      leaderboard: [],
      teamBoard: [],
      error: "no-game",
    };
  }
  const [firstRound, players, rounds, faces, teams] = await Promise.all([
    getRound(session.current_round_id),
    getPlayers(session.id),
    getRounds(session.id),
    getFacesCached(),
    getTeamsCached(),
  ]);
  let round = firstRound;
  const phase = derivePhase(session, round, now);
  if (round && phase === "results") round = await ensureScored(session, round);
  const active = players.filter((p) => !p.kicked);
  const teamOf = teamNames(players, teams);

  const state: ScreenState = {
    serverNow: now,
    phase,
    session: sessionInfo(session),
    players: active.map((p) => ({ id: p.id, name: p.display_name, team: teamOf.get(p.id) ?? null })),
    teams: teams.map((t) => t.name),
    round: null,
    results: null,
    leaderboard: [],
    teamBoard: [],
  };

  if (round && phase !== "lobby") {
    const face = faces.find((f) => f.id === round!.face_id) ?? null;
    const answers = await getAnswers([round.id]);
    const eligible = round.eligible ?? [];
    state.round = {
      ...roundInfo(round, rounds, now),
      imageUrl: face?.image_url ?? null,
      imgW: face?.img_w ?? 1000,
      imgH: face?.img_h ?? 1000,
      crop: face?.eyes_crop ?? { x: 0, y: 0, w: 1, h: 1 },
      showFull: face?.show_full_photo ?? false,
      answered: answers.filter((a) => a.final !== null).length,
      eligibleNames: active.filter((p) => eligible.includes(p.id)).map((p) => p.display_name),
    };
    if (phase === "results" || phase === "final") {
      const names = new Map(players.map((p) => [p.id, p.display_name]));
      const roundMs = session.round_seconds * 1000;
      const good = answers.filter((a) => a.result === "correct" || a.result === "close");
      state.results = {
        answer: round.answer_text,
        answeredCount: answers.filter((a) => a.result && a.result !== "blank").length,
        correctCount: good.length,
        fastest: good
          .filter((a) => names.has(a.player_id) && !players.find((p) => p.id === a.player_id)?.kicked)
          .sort((a, b) => (b.ms_left ?? 0) - (a.ms_left ?? 0) || t(a.submitted_at) - t(b.submitted_at))
          .slice(0, 5)
          .map((a) => ({
            name: names.get(a.player_id)!,
            team: teamOf.get(a.player_id) ?? null,
            seconds: Math.max(0, (roundMs - (a.ms_left ?? 0)) / 1000),
            points: a.points,
            result: a.result as Result,
          })),
      };
    }
  }

  if (phase === "results" || phase === "final") {
    const { board, teamBoard } = await loadBoards(session, { rounds, players, teams });
    const prev =
      phase === "results" && round && !round.sudden_death
        ? await loadBoards(session, { rounds, players, teams, excludeRoundId: round.id })
        : null;
    const prevRank = new Map(prev?.board.map((r) => [r.playerId, r.rank]) ?? []);
    state.leaderboard = board.map((r) => ({ ...r, prevRank: prevRank.get(r.playerId) ?? null }));
    const prevTeamRank = new Map(prev?.teamBoard.map((t) => [t.teamId, t.rank]) ?? []);
    state.teamBoard = teamBoard.map((t) => ({ ...t, prevRank: prevTeamRank.get(t.teamId) ?? null }));
  }
  return state;
}

// ---------------------------------------------------------------- admin

export async function adminState(): Promise<AdminState> {
  const now = Date.now();
  const faces = await getFaces();
  const session = await getSession();
  const base: AdminState = {
    serverNow: now,
    phase: "lobby",
    session: null,
    faces: faces.map((f) => ({
      id: f.id,
      answer: f.answer,
      image_url: f.image_url,
      img_w: f.img_w,
      img_h: f.img_h,
      eyes_crop: f.eyes_crop,
      show_full_photo: f.show_full_photo,
      sort_order: f.sort_order,
    })),
    usedFaceIds: [],
    nextFace: faces[0] ? { id: faces[0].id, answer: faces[0].answer } : null,
    players: [],
    round: null,
    answers: [],
    leaderboard: [],
    teamBoard: [],
    teamCount: 0,
    tiedForFirst: [],
  };
  if (!session) {
    base.teamCount = (await getTeams()).length;
    return base;
  }

  let round = await getRound(session.current_round_id);
  const phase = derivePhase(session, round, now);
  if (round && phase === "results") round = await ensureScored(session, round);
  const [players, rounds, teams] = await Promise.all([getPlayers(session.id), getRounds(session.id), getTeams()]);
  const teamOf = teamNames(players, teams);
  const used = new Set(rounds.map((r) => r.face_id).filter(Boolean) as string[]);
  const next = faces.find((f) => !used.has(f.id)) ?? null;
  const { board, teamBoard } = await loadBoards(session, { rounds, players, teams });
  const names = new Map(players.map((p) => [p.id, p.display_name]));

  base.phase = phase;
  base.session = {
    id: session.id,
    code: session.join_code,
    roundSeconds: session.round_seconds,
    closeRule: session.close_rule,
    roundIndex: session.round_index,
  };
  base.usedFaceIds = [...used];
  base.nextFace = next ? { id: next.id, answer: next.answer } : null;
  base.players = players.map((p) => ({
    id: p.id,
    name: p.display_name,
    team: teamOf.get(p.id) ?? null,
    kicked: p.kicked,
    hasDevice: !!p.device_token,
  }));
  base.leaderboard = board;
  base.teamBoard = teamBoard;
  base.teamCount = teams.length;
  base.tiedForFirst = tiedForFirst(board).map((r) => ({ id: r.playerId, name: r.name }));
  if (round) {
    base.round = {
      id: round.id,
      answer: round.answer_text,
      suddenDeath: round.sudden_death,
      startedAt: t(round.started_at),
      endsAt: t(round.ends_at),
    };
    const answers = await getAnswers([round.id]);
    base.answers = answers
      .map((a) => ({
        id: a.id,
        playerName: names.get(a.player_id) ?? "?",
        team: teamOf.get(a.player_id) ?? null,
        typedText: typedToText(round!.pattern, (a.final ?? a.draft ?? []) as string[]),
        result: a.result,
        points: a.points,
        accepted: a.accepted,
        secondsLeft: a.final !== null && a.ms_left !== null ? a.ms_left / 1000 : null,
      }))
      .sort((a, b) => b.points - a.points || a.playerName.localeCompare(b.playerName));
  }
  return base;
}
