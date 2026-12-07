// POST /api/join { code, name, token? } → { token, name }
import { randomUUID } from "node:crypto";
import { cleanName, getSession, nameKey, type PlayerRow } from "@/lib/game";
import { fail, handle, json } from "@/lib/http";
import { db } from "@/lib/supabase";

export const POST = handle(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const session = await getSession(String(body.code ?? ""));
  if (!session) return fail("No game found with that code. Check the code on the big screen.", 404);
  if (session.phase === "final") return fail("This game has finished.", 409);

  const name = cleanName(body.name);
  if (name.length < 2 || name.length > 16) return fail("Your name must be 2 to 16 characters.");
  const key = nameKey(name);
  const token: string = typeof body.token === "string" ? body.token : "";

  const { data: existing } = await db()
    .from("players")
    .select("*")
    .eq("session_id", session.id)
    .eq("name_key", key)
    .maybeSingle<PlayerRow>();

  if (existing) {
    if (existing.kicked) return fail("This name was removed by the host.", 403);
    if (token && existing.device_token === token) return json({ token, name: existing.display_name });
    if (!existing.device_token) {
      // The host pressed "Reset device": the player reclaims their name (and score) from a new phone.
      const fresh = randomUUID();
      await db().from("players").update({ device_token: fresh }).eq("id", existing.id);
      return json({ token: fresh, name: existing.display_name });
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
    .insert({ session_id: session.id, display_name: name, name_key: key, device_token: fresh });
  if (error) {
    if (error.code === "23505") return fail(`"${name}" was just taken. Try another name.`, 409);
    throw new Error(error.message);
  }
  return json({ token: fresh, name });
});
