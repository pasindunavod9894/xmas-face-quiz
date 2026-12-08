// POST /api/join { team, code?, name, token? } → { token, name, code, team }
// `team` is the team code from the team's QR link (/join?team=…). Every player joins a team.
// It joins the active game (or the game with `code`, when given).
import { randomUUID } from "node:crypto";
import { cleanName, getSession, getTeamByCode, getTeams, nameKey, removePlayer, type PlayerRow } from "@/lib/game";
import { fail, handle, json } from "@/lib/http";
import { db } from "@/lib/supabase";

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim();
  const teamCode = typeof body.team === "string" ? body.team : "";

  if (!teamCode) return fail("Pick your team.", 400);
  const team = await getTeamByCode(teamCode);
  if (!team) return fail("This team QR code is not valid any more. Ask the host for your team's QR code.", 404);

  // A team QR joins whichever game is running; a typed code joins that game.
  const session = await getSession(code || null);
  if (!session) {
    return fail(code ? "No game found with that code. Check the code on the big screen." : "The game has not started yet. Try again in a moment.", 404);
  }
  if (session.phase === "final") return fail("This game has finished.", 409);

  const token: string = typeof body.token === "string" ? body.token : "";
  const ok = (t: string, p: { display_name: string }, teamName = team.name, alreadyJoined = false) =>
    json({ token: t, name: p.display_name, code: session.join_code, team: teamName, alreadyJoined });

  // One player per phone: a phone that already joined this game gets its player back,
  // whatever name or team QR it uses now (no second player, no team switching).
  if (token) {
    const { data: mine } = await db()
      .from("players")
      .select("*")
      .eq("session_id", session.id)
      .eq("device_token", token)
      .maybeSingle<PlayerRow>();
    if (mine && !mine.kicked) {
      const myTeam = (await getTeams()).find((t) => t.id === mine.team_id)?.name ?? team.name;
      return ok(token, mine, myTeam, true);
    }
  }

  const name = cleanName(body.name);
  if (name.length < 2 || name.length > 16) return fail("Your name must be 2 to 16 characters.");
  const key = nameKey(name);

  let { data: existing } = await db()
    .from("players")
    .select("*")
    .eq("session_id", session.id)
    .eq("name_key", key)
    .maybeSingle<PlayerRow>();
  // Players removed before removing meant deleting: clear them out so the name is free.
  if (existing?.kicked) {
    await removePlayer(existing.id);
    existing = null;
  }

  if (existing) {
    // Rejoining keeps the player's first team.
    if (token && existing.device_token === token) return ok(token, existing);
    if (!existing.device_token) {
      // The host pressed "Reset device": the player reclaims their name (and score) from a new phone.
      const fresh = randomUUID();
      await db().from("players").update({ device_token: fresh }).eq("id", existing.id);
      return ok(fresh, existing);
    }
    const { data: taken } = await db().from("players").select("name_key").eq("session_id", session.id);
    const keys = new Set((taken ?? []).map((r) => r.name_key as string));
    let n = 2;
    while (keys.has(nameKey(`${name} ${n}`)) && n < 99) n++;
    const suggestion = `${name.slice(0, 13)} ${n}`;
    return fail(`"${name}" is taken. Try "${suggestion}".`, 409, { suggestion });
  }

  const fresh = randomUUID();
  const { error } = await db()
    .from("players")
    .insert({ session_id: session.id, display_name: name, name_key: key, device_token: fresh, team_id: team.id });
  if (error) {
    if (error.code === "23505") return fail(`"${name}" was just taken. Try another name.`, 409);
    throw new Error(error.message);
  }
  return ok(fresh, { display_name: name });
});
