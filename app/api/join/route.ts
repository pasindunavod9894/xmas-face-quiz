// POST /api/join { team?, code?, name, token? } → { token, name, code, team }
// `team` is the team code from the team's QR link (/join?team=…). It joins the active game.
// Once the host has made teams, every player must join a team.
import { randomUUID } from "node:crypto";
import { cleanName, getSession, getTeamByCode, getTeams, nameKey, type PlayerRow } from "@/lib/game";
import { fail, handle, json } from "@/lib/http";
import { db } from "@/lib/supabase";

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const code = String(body.code ?? "").trim();
  const teamCode = typeof body.team === "string" ? body.team : "";

  const team = teamCode ? await getTeamByCode(teamCode) : null;
  if (teamCode && !team) return fail("This team QR code is not valid any more. Ask the host for your team's QR code.", 404);
  if (!team && (await getTeams()).length > 0) return fail("Pick your team.", 400);

  // A team QR joins whichever game is running; a typed code joins that game.
  const session = await getSession(code || null);
  if (!session) {
    return fail(code ? "No game found with that code. Check the code on the big screen." : "The game has not started yet. Try again in a moment.", 404);
  }
  if (session.phase === "final") return fail("This game has finished.", 409);

  const name = cleanName(body.name);
  if (name.length < 2 || name.length > 16) return fail("Your name must be 2 to 16 characters.");
  const key = nameKey(name);
  const token: string = typeof body.token === "string" ? body.token : "";
  const ok = (t: string, p: { display_name: string }) =>
    json({ token: t, name: p.display_name, code: session.join_code, team: team?.name ?? null });

  const { data: existing } = await db()
    .from("players")
    .select("*")
    .eq("session_id", session.id)
    .eq("name_key", key)
    .maybeSingle<PlayerRow>();

  if (existing) {
    if (existing.kicked) return fail("This name was removed by the host.", 403);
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
    .insert({ session_id: session.id, display_name: name, name_key: key, device_token: fresh, team_id: team?.id ?? null });
  if (error) {
    if (error.code === "23505") return fail(`"${name}" was just taken. Try another name.`, 409);
    throw new Error(error.message);
  }
  return ok(fresh, { display_name: name });
});
