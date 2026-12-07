// GET /api/state?code=XMAS&token=… — everything a player's phone needs right now.
import { playerState } from "@/lib/game";
import { handle, json } from "@/lib/http";

export const GET = handle(async (req: Request) => {
  const url = new URL(req.url);
  const code = url.searchParams.get("code") ?? "";
  const token = url.searchParams.get("token") ?? "";
  return json(await playerState(code, token));
});
