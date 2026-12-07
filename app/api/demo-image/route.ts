// Demo mode only: serves photos uploaded to the in-memory store.
import { demo } from "@/lib/supabase";

export async function GET(req: Request) {
  const file = demo()?.files.get(new URL(req.url).searchParams.get("path") ?? "");
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.body), { headers: { "Content-Type": file.type, "Cache-Control": "public, max-age=3600" } });
}
