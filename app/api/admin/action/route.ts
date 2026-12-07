// POST /api/admin/action { action, ... } — every host button. Needs the x-host-password header.
import {
  READY_MS,
  cleanName,
  derivePhase,
  ensureScored,
  getFaces,
  getRound,
  getRounds,
  getSession,
  loadLeaderboard,
  nameKey,
  type AnswerRow,
  type RoundRow,
  type SessionRow,
} from "@/lib/game";
import { fail, handle, json, requireHost } from "@/lib/http";
import { buildPattern, planHints } from "@/lib/name";
import { evaluate, tiedForFirst } from "@/lib/scoring";
import { db } from "@/lib/supabase";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I or O, they look like 1 and 0

async function newCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");
    const { data } = await db().from("sessions").select("id").eq("join_code", code).maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not create a join code, try again");
}

/** Make sure the current round is finished and scored before moving on. Returns an error message or null. */
async function settleCurrentRound(session: SessionRow): Promise<string | null> {
  const round = await getRound(session.current_round_id);
  const phase = derivePhase(session, round, Date.now());
  if (phase === "ready" || phase === "typing") return "A round is still running. Use End round now first.";
  if (phase === "closing") return "Collecting the last answers, try again in 2 seconds.";
  if (round) await ensureScored(session, round);
  return null;
}

async function createRound(session: SessionRow, faceId: string, answer: string, sudden: boolean, eligible: string[] | null) {
  const { pattern, letters } = buildPattern(answer);
  if (letters.length === 0) throw new Error(`The answer "${answer}" has no letters`);
  const startedAt = Date.now() + READY_MS;
  const endsAt = startedAt + session.round_seconds * 1000;
  const rounds = await getRounds(session.id);
  const { data: round, error } = await db()
    .from("rounds")
    .insert({
      session_id: session.id,
      round_index: rounds.length,
      face_id: faceId,
      answer_text: answer,
      pattern,
      letters,
      hint_plan: planHints(pattern),
      started_at: new Date(startedAt).toISOString(),
      ends_at: new Date(endsAt).toISOString(),
      sudden_death: sudden,
      eligible,
    })
    .select("*")
    .single<RoundRow>();
  if (error) throw new Error(error.message);
  await db()
    .from("sessions")
    .update({
      phase: "question",
      current_round_id: round.id,
      round_index: round.round_index,
      round_started_at: round.started_at,
      round_ends_at: round.ends_at,
    })
    .eq("id", session.id);
  return round;
}

async function unusedFace(session: SessionRow) {
  const [faces, rounds] = await Promise.all([getFaces(), getRounds(session.id)]);
  const used = new Set(rounds.map((r) => r.face_id));
  return faces.find((f) => !used.has(f.id)) ?? null;
}

async function rescore(answerId: string) {
  const { data: a } = await db().from("answers").select("*").eq("id", answerId).single<AnswerRow>();
  if (!a) return;
  const round = await getRound(a.round_id);
  if (!round) return;
  const { data: session } = await db().from("sessions").select("*").eq("id", round.session_id).single<SessionRow>();
  if (!session) return;
  const submitted = a.final !== null;
  const { result, points } = evaluate({
    typed: (a.final ?? a.draft ?? []) as string[],
    letters: round.letters,
    msLeft: submitted ? (a.ms_left ?? 0) : 0,
    roundMs: session.round_seconds * 1000,
    closeRule: session.close_rule,
    accepted: a.accepted,
    hintIndexes: round.hint_plan.flat(),
  });
  await db().from("answers").update({ result, points }).eq("id", a.id);
}

export const POST = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");

  if (action === "new-game") {
    await db().from("sessions").update({ active: false }).eq("active", true);
    const roundSeconds = Math.min(120, Math.max(10, Number(body.roundSeconds) || 30));
    const { data, error } = await db()
      .from("sessions")
      .insert({ join_code: await newCode(), round_seconds: roundSeconds })
      .select("*")
      .single<SessionRow>();
    if (error) throw new Error(error.message);
    return json({ ok: true, code: data.join_code });
  }

  const session = await getSession();
  if (!session) return fail("Create a new game first");

  switch (action) {
    case "start-round": {
      if (session.phase === "final") return fail("The game is over. Create a new game to play again.");
      const problem = await settleCurrentRound(session);
      if (problem) return fail(problem);
      const face = await unusedFace(session);
      if (!face) return fail("No faces left. Show the final leaderboard, or add more faces in Setup.");
      await createRound(session, face.id, face.answer, false, null);
      return json({ ok: true });
    }

    case "end-round": {
      const round = await getRound(session.current_round_id);
      const phase = derivePhase(session, round, Date.now());
      if (!round || (phase !== "ready" && phase !== "typing")) return fail("No round is running");
      const now = new Date(Date.now()).toISOString();
      const startedAt = Date.parse(round.started_at) > Date.now() ? now : round.started_at;
      await db().from("rounds").update({ ends_at: now, started_at: startedAt }).eq("id", round.id);
      await db().from("sessions").update({ round_ends_at: now, round_started_at: startedAt }).eq("id", session.id);
      return json({ ok: true });
    }

    case "final": {
      const problem = await settleCurrentRound(session);
      if (problem) return fail(problem);
      await db().from("sessions").update({ phase: "final" }).eq("id", session.id);
      return json({ ok: true });
    }

    case "sudden-death": {
      const problem = await settleCurrentRound(session);
      if (problem) return fail(problem);
      const tied = tiedForFirst(await loadLeaderboard(session));
      if (tied.length < 2) return fail("Nobody is tied for 1st place");
      const face = await unusedFace(session);
      if (!face) return fail("Add one more face in Setup to use as the sudden-death face.");
      await createRound(session, face.id, face.answer, true, tied.map((r) => r.playerId));
      return json({ ok: true });
    }

    case "kick":
      await db().from("players").update({ kicked: true, device_token: null }).eq("id", body.playerId).eq("session_id", session.id);
      return json({ ok: true });

    case "unkick":
      await db().from("players").update({ kicked: false }).eq("id", body.playerId).eq("session_id", session.id);
      return json({ ok: true });

    case "reset-device":
      await db().from("players").update({ device_token: null }).eq("id", body.playerId).eq("session_id", session.id);
      return json({ ok: true });

    case "rename": {
      const name = cleanName(body.name);
      if (name.length < 2 || name.length > 16) return fail("Names must be 2 to 16 characters");
      const { error } = await db()
        .from("players")
        .update({ display_name: name, name_key: nameKey(name) })
        .eq("id", body.playerId)
        .eq("session_id", session.id);
      if (error) return fail(error.code === "23505" ? "Another player already has that name" : error.message);
      return json({ ok: true });
    }

    case "accept": {
      const { data: a } = await db().from("answers").select("accepted").eq("id", body.answerId).maybeSingle();
      if (!a) return fail("Answer not found");
      await db().from("answers").update({ accepted: !a.accepted }).eq("id", body.answerId);
      await rescore(String(body.answerId));
      return json({ ok: true });
    }

    case "settings": {
      const patch: Record<string, unknown> = {};
      if (typeof body.closeRule === "boolean") patch.close_rule = body.closeRule;
      if (body.roundSeconds !== undefined) patch.round_seconds = Math.min(120, Math.max(10, Number(body.roundSeconds) || 30));
      await db().from("sessions").update(patch).eq("id", session.id);
      if (typeof body.closeRule === "boolean") {
        const updated = { ...session, ...patch } as SessionRow;
        for (const r of await getRounds(session.id)) if (r.scored_at) await ensureScored(updated, r, true);
      }
      return json({ ok: true });
    }

    default:
      return fail(`Unknown action "${action}"`);
  }
});
