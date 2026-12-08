// GET /api/teams — team names and codes for the join page, plus the active game's code.
import { getSession, getTeams } from "@/lib/game";
import { handle, json } from "@/lib/http";

export const GET = handle(async () => {
  const [teams, session] = await Promise.all([getTeams(), getSession()]);
  return json({
    teams: teams.map((t) => ({ name: t.name, code: t.code })),
    session: session ? { code: session.join_code, finished: session.phase === "final" } : null,
  });
});
