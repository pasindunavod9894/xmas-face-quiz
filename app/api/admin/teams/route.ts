// Teams for the QR generator. Needs the x-host-password header.
// GET                      → { teams: [{ id, name, code, members }] } (members = players in the active game)
// POST   json { name }     → add a team
// PATCH  json { id, name } → rename a team (its QR code stays the same)
// DELETE ?id=…             → delete a team (refused while it has players in the current game)
import { clearStaticCache, cleanName, getPlayers, getSession, getTeams, nameKey, randomCode } from "@/lib/game";
import { fail, handle, json, requireHost } from "@/lib/http";
import { db } from "@/lib/supabase";

const checkName = (name: string) => (name.length < 2 || name.length > 24 ? "Team names must be 2 to 24 characters" : null);

export const GET = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const [teams, session] = await Promise.all([getTeams(), getSession()]);
  const players = session ? (await getPlayers(session.id)).filter((p) => !p.kicked) : [];
  return json({
    teams: teams.map((t) => ({
      id: t.id,
      name: t.name,
      code: t.code,
      members: players.filter((p) => p.team_id === t.id).length,
    })),
  });
});

export const POST = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const name = cleanName(body.name);
  const problem = checkName(name);
  if (problem) return fail(problem);
  for (let i = 0; i < 20; i++) {
    const { error } = await db().from("teams").insert({ name, name_key: nameKey(name), code: randomCode(6) });
    if (!error) {
      clearStaticCache();
      return json({ ok: true });
    }
    if (error.code !== "23505") throw new Error(error.message);
    const { data: same } = await db().from("teams").select("id").eq("name_key", nameKey(name)).maybeSingle();
    if (same) return fail(`There is already a team called "${name}"`);
    // Otherwise the random code was taken: try another one.
  }
  throw new Error("Could not create a team code, try again");
});

export const PATCH = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const name = cleanName(body.name);
  const problem = checkName(name);
  if (problem) return fail(problem);
  const { error } = await db().from("teams").update({ name, name_key: nameKey(name) }).eq("id", String(body.id ?? ""));
  if (error) return fail(error.code === "23505" ? `There is already a team called "${name}"` : error.message);
  clearStaticCache();
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) return fail("Missing team id");
  // Every player must have a team, so a team in use cannot go.
  const session = await getSession();
  const members = session ? (await getPlayers(session.id)).filter((p) => !p.kicked && p.team_id === id).length : 0;
  if (members > 0) {
    return fail(
      `This team has ${members} ${members === 1 ? "player" : "players"} in the current game. Remove them in /admin → Players, or start a new game first.`,
    );
  }
  await db().from("players").update({ team_id: null }).eq("team_id", id); // kicked players and old games
  await db().from("teams").delete().eq("id", id);
  clearStaticCache();
  return json({ ok: true });
});
