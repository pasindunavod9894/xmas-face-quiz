// Faces setup. Needs the x-host-password header.
// POST   multipart { file, answer, imgW, imgH }  → add a face
// PATCH  json { id, answer?, eyes_crop?, show_full_photo? } or { order: [ids] }
// DELETE ?id=…
import { randomUUID } from "node:crypto";
import { clearStaticCache, type FaceRow } from "@/lib/game";
import { fail, handle, json, requireHost } from "@/lib/http";
import { buildPattern } from "@/lib/name";
import { db } from "@/lib/supabase";

const clamp01 = (n: unknown) => Math.min(1, Math.max(0, Number(n) || 0));

export const POST = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const form = await req.formData();
  const file = form.get("file");
  const answer = String(form.get("answer") ?? "").trim().replace(/\s+/g, " ");
  if (!(file instanceof File) || file.size === 0) return fail("Choose a photo");
  if (!answer || buildPattern(answer).letters.length === 0) return fail("Type the person's name");
  if (file.size > 4_000_000) return fail("Photo is too large (max 4 MB)");

  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${randomUUID()}.${ext}`; // random name, so the file name never gives the answer away
  const up = await db().storage.from("faces").upload(path, await file.arrayBuffer(), {
    contentType: file.type || "image/jpeg",
    upsert: false,
  });
  if (up.error) return fail(`Upload failed: ${up.error.message}. Did you run supabase/schema.sql?`, 500);
  const imageUrl = db().storage.from("faces").getPublicUrl(path).data.publicUrl;

  const { data: last } = await db().from("faces").select("sort_order").order("sort_order", { ascending: false }).limit(1);
  const { error } = await db().from("faces").insert({
    answer,
    image_path: path,
    image_url: imageUrl,
    img_w: Math.round(Number(form.get("imgW")) || 1000),
    img_h: Math.round(Number(form.get("imgH")) || 1000),
    sort_order: ((last?.[0]?.sort_order as number | undefined) ?? -1) + 1,
  });
  if (error) throw new Error(error.message);
  clearStaticCache();
  return json({ ok: true });
});

export const PATCH = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));

  if (Array.isArray(body.order)) {
    await Promise.all(
      (body.order as string[]).map((id, i) => db().from("faces").update({ sort_order: i }).eq("id", id)),
    );
    clearStaticCache();
    return json({ ok: true });
  }

  const patch: Partial<FaceRow> = {};
  if (typeof body.answer === "string") {
    const answer = body.answer.trim().replace(/\s+/g, " ");
    if (!answer || buildPattern(answer).letters.length === 0) return fail("The name needs at least one letter");
    patch.answer = answer;
  }
  if (body.eyes_crop) {
    const c = body.eyes_crop;
    const x = clamp01(c.x);
    const y = clamp01(c.y);
    patch.eyes_crop = {
      x,
      y,
      w: Math.max(0.02, Math.min(1 - x, clamp01(c.w))),
      h: Math.max(0.02, Math.min(1 - y, clamp01(c.h))),
    };
  }
  if (typeof body.show_full_photo === "boolean") patch.show_full_photo = body.show_full_photo;
  const { error } = await db().from("faces").update(patch).eq("id", body.id);
  if (error) throw new Error(error.message);
  clearStaticCache();
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const denied = requireHost(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id");
  const { data: face } = await db().from("faces").select("*").eq("id", id).maybeSingle<FaceRow>();
  if (!face) return fail("Face not found", 404);
  await db().storage.from("faces").remove([face.image_path]);
  await db().from("faces").delete().eq("id", face.id);
  clearStaticCache();
  return json({ ok: true });
});
