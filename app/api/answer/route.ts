// POST /api/answer { code, token, roundId, letters: string[], final: boolean }
// Saves a draft, or locks the answer in. The server clock decides the time left.
import { GRACE_MS, getRound, getSession, type PlayerRow } from "@/lib/game";
import { fail, handle, json } from "@/lib/http";
import { letterCount, sanitizeTyped } from "@/lib/name";
import { db } from "@/lib/supabase";

export const POST = handle(async (req: Request) => {
  const now = Date.now();
  const body = await req.json().catch(() => ({}));
  const session = await getSession(String(body.code ?? ""));
  if (!session) return fail("No game found", 404);

  const token = typeof body.token === "string" ? body.token : "";
  if (!token) return fail("Please join the game again", 401);
  // Independent lookups run side by side: each database call is a network round trip.
  const [{ data: player }, round] = await Promise.all([
    db().from("players").select("*").eq("session_id", session.id).eq("device_token", token).maybeSingle<PlayerRow>(),
    getRound(session.current_round_id),
  ]);
  if (!player) return fail("Please join the game again", 401);
  if (player.kicked) return fail("Removed by the host", 403);

  if (session.phase !== "question" || session.current_round_id !== body.roundId || !round) {
    return fail("This round is not open", 409);
  }
  if (round.sudden_death && !(round.eligible ?? []).includes(player.id)) {
    return fail("Only the tied players answer in sudden death", 403);
  }
  const startedAt = Date.parse(round.started_at);
  const endsAt = Date.parse(round.ends_at);
  if (now < startedAt) return fail("The round has not started yet", 409);
  if (now > endsAt + GRACE_MS) return fail("Time is up", 409);

  const letters = sanitizeTyped(body.letters, letterCount(round.pattern));
  const isFinal = body.final === true;
  const patch = isFinal
    ? {
        final: letters,
        draft: letters,
        submitted_at: new Date(now).toISOString(),
        ms_left: Math.max(0, Math.min(session.round_seconds * 1000, endsAt - now)),
        updated_at: new Date(now).toISOString(),
      }
    : { draft: letters, updated_at: new Date(now).toISOString() };

  // Update the answer while it is not locked in. Only the very first save of a round creates the row.
  const update = async () => {
    const { data, error } = await db()
      .from("answers")
      .update(patch)
      .eq("round_id", round.id)
      .eq("player_id", player.id)
      .is("final", null)
      .select("id");
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  };
  let saved = await update();
  if (!saved) {
    const { error } = await db().from("answers").insert({ round_id: round.id, player_id: player.id, ...patch });
    if (!error) saved = true;
    else if (error.code === "23505") saved = await update(); // already there: locked in, or created a moment ago
    else throw new Error(error.message);
  }
  return json({ ok: true, locked: isFinal || !saved });
});
