// GET /api/screen[?code=XMAS] — everything the big screen needs (latest active game by default).
import { screenState } from "@/lib/game";
import { handle, json } from "@/lib/http";

export const GET = handle(async (req: Request) => {
  const code = new URL(req.url).searchParams.get("code");
  return json(await screenState(code));
});
