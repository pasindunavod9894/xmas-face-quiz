"use client";
// Host page: game controls, round answers (with Accept), leaderboard, players, faces setup.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import HostLogin from "@/components/HostLogin";
import { EyesImage, Loader } from "@/components/Visuals";
import { APP_NAME, HOST_TEAM } from "@/lib/brand";
import { buildPattern } from "@/lib/name";
import { ordinal } from "@/lib/scoring";
import type { AdminFace, AdminState, Crop } from "@/lib/types";
import { useHost } from "@/lib/useHost";

export default function Admin() {
  const { pw, api } = useHost(); // pw is undefined while rendering on the server
  const [state, setState] = useState<AdminState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"game" | "faces" | "players">("game");
  const [busy, setBusy] = useState(false);
  const offset = useRef(0);
  // Server-corrected clock for the countdown, updated 4 times a second.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset.current), 250);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    if (!pw) return;
    try {
      const t0 = Date.now();
      const s = (await api("/api/admin/overview")) as AdminState;
      offset.current = s.serverNow - (t0 + Date.now()) / 2;
      setState(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    }
  }, [api, pw]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, 2000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      await api("/api/admin/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  if (pw === undefined) return null; // first render on the server
  if (!pw) return <HostLogin />;

  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold gold-text">{APP_NAME} · Host</h1>
          <p className="text-xs uppercase tracking-widest opacity-60">{HOST_TEAM}</p>
        </div>
        <nav className="flex flex-wrap gap-2">
          {(["game", "faces", "players"] as const).map((t) => (
            <button key={t} className={`btn ${tab === t ? "btn-gold" : "btn-ghost"} py-2 capitalize`} onClick={() => setTab(t)}>
              {t === "faces" ? `Faces (${state?.faces.length ?? 0})` : t === "players" ? `Players (${state?.players.filter((p) => !p.kicked).length ?? 0})` : "Game"}
            </button>
          ))}
          <a className="btn btn-ghost py-2" href="/qr-generator" target="_blank">
            Team QR codes ↗
          </a>
        </nav>
      </header>
      {error && (
        <p className="rounded-xl bg-crimson/25 p-3" onClick={() => setError(null)}>
          {error}
        </p>
      )}
      {!state ? (
        <Loader className="py-16" label="Loading" />
      ) : tab === "game" ? (
        <GameTab state={state} now={now} act={act} busy={busy} />
      ) : tab === "faces" ? (
        <FacesTab state={state} api={api} reload={load} setError={setError} />
      ) : (
        <PlayersTab state={state} act={act} />
      )}
    </main>
  );
}

type Act = (action: string, extra?: Record<string, unknown>, confirmText?: string) => Promise<void>;

function GameTab({ state, now, act, busy }: { state: AdminState; now: number; act: Act; busy: boolean }) {
  const s = state.session;
  const [secs, setSecs] = useState(30);
  if (!s) {
    return (
      <section className="card space-y-4 p-5">
        <h2 className="font-display text-2xl font-bold">Start a new game</h2>
        {state.teamCount === 0 && (
          <p className="rounded-xl bg-amber-400/20 p-3 text-sm">
            Players join in teams.{" "}
            <a className="font-bold text-gold underline" href="/qr-generator" target="_blank">
              Create the teams and their QR codes
            </a>{" "}
            before the party.
          </p>
        )}
        <p className="opacity-80">Add faces in the Faces tab first. Then create a game and open the big screen on the projector.</p>
        <label className="flex items-center gap-3">
          Seconds per round
          <input className="input w-24" type="number" min={10} max={120} value={secs} onChange={(e) => setSecs(Number(e.target.value))} />
        </label>
        <button className="btn btn-gold" disabled={busy} onClick={() => act("new-game", { roundSeconds: secs })}>
          Create game
        </button>
      </section>
    );
  }
  const r = state.round;
  const msLeft = r ? r.endsAt - now : 0;
  const noTeams = state.teamCount === 0 && (
    <p className="rounded-xl bg-amber-400/20 p-3 text-sm">
      Nobody can join yet: every player joins a team.{" "}
      <a className="font-bold text-gold underline" href="/qr-generator" target="_blank">
        Create the teams and their QR codes
      </a>
      .
    </p>
  );
  const running = state.phase === "ready" || state.phase === "typing";
  const usedCount = state.usedFaceIds.length;
  return (
    <>
      <section className="card space-y-4 p-5">
        {noTeams}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm opacity-70">Join code</p>
            <p className="font-mono text-4xl font-extrabold tracking-widest text-gold">{s.code}</p>
          </div>
          <div className="text-right">
            <p className="text-sm opacity-70">Status</p>
            <p className="text-xl font-bold capitalize">
              {state.phase}
              {running && ` · ${Math.max(0, Math.ceil(msLeft / 1000))}s left`}
            </p>
            <p className="text-sm opacity-70">
              Faces used {usedCount} of {state.faces.length}
            </p>
          </div>
        </div>
        {r && (
          <p className="rounded-xl bg-black/30 p-3">
            {r.suddenDeath ? "Sudden death" : "Current face"}: <b className="text-gold">{r.answer}</b>
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {running ? (
            <button className="btn btn-red" disabled={busy} onClick={() => act("end-round")}>
              End round now
            </button>
          ) : state.phase !== "final" ? (
            <>
              <button className="btn btn-gold" disabled={busy || !state.nextFace || state.phase === "closing"} onClick={() => act("start-round")}>
                {state.nextFace ? `Start round ${usedCount + 1}` : "No faces left"}
              </button>
              <button className="btn btn-ghost" disabled={busy || state.phase === "closing"} onClick={() => act("final", {}, "Show the final leaderboard and end the game?")}>
                Show final leaderboard
              </button>
            </>
          ) : null}
          {state.phase === "final" && state.tiedForFirst.length > 1 && (
            <button className="btn btn-red" disabled={busy} onClick={() => act("sudden-death")}>
              Sudden death: {state.tiedForFirst.map((p) => p.name).join(" vs ")}
            </button>
          )}
          <a className="btn btn-ghost" href="/" target="_blank">
            Open big screen ↗
          </a>
          <button
            className="btn btn-ghost ml-auto text-sm"
            disabled={busy}
            onClick={() => act("new-game", { roundSeconds: s.roundSeconds }, "Start a brand new game? Everyone has to join again and scores reset.")}
          >
            New game
          </button>
        </div>
        {state.nextFace && !running && state.phase !== "final" && (
          <p className="text-sm opacity-70">Next face: {state.nextFace.answer}</p>
        )}
        <div className="flex flex-wrap items-center gap-6 border-t border-ivory/10 pt-3 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.closeRule} onChange={(e) => act("settings", { closeRule: e.target.checked })} />
            Partial credit: points for the share of letters typed right
          </label>
          <label className="flex items-center gap-2">
            Seconds per round
            <input
              className="input w-20 py-1"
              type="number"
              min={10}
              max={120}
              defaultValue={s.roundSeconds}
              onBlur={(e) => Number(e.target.value) !== s.roundSeconds && act("settings", { roundSeconds: Number(e.target.value) })}
            />
          </label>
        </div>
      </section>

      {r && state.answers.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 font-display text-2xl font-bold">Answers this round ({state.answers.length})</h2>
          <div className="space-y-1">
            {state.answers.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory/10 py-1">
                <span className="w-40 font-bold">
                  {a.playerName}
                  {a.team && <span className="block text-xs font-normal opacity-60">{a.team}</span>}
                </span>
                <span className="flex-1 font-mono">{a.typedText}</span>
                <span className="w-40 text-right text-sm">
                  {a.result ? (
                    <>
                      <span className={a.result === "correct" ? "text-emerald-400" : a.result === "close" ? "text-amber-300" : "text-crimson"}>
                        {a.result}
                      </span>{" "}
                      {a.points} pts{a.secondsLeft !== null && ` · ${a.secondsLeft.toFixed(1)}s left`}
                    </>
                  ) : a.secondsLeft !== null ? (
                    "locked in"
                  ) : (
                    "typing…"
                  )}
                </span>
                {a.result && a.result !== "blank" && (a.result !== "correct" || a.accepted) && (
                  <button className="btn btn-ghost px-2 py-1 text-xs" onClick={() => act("accept", { answerId: a.id })}>
                    {a.accepted ? "Undo accept" : "Accept"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <AdminLeaderboard state={state} />
    </>
  );
}

function AdminLeaderboard({ state }: { state: AdminState }) {
  const [view, setView] = useState<"individual" | "team">("individual");
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-bold">Leaderboard</h2>
        <div className="flex gap-2">
          <button className={`btn ${view === "individual" ? "btn-gold" : "btn-ghost"} px-3 py-1 text-sm`} onClick={() => setView("individual")}>
            Individual
          </button>
          <button className={`btn ${view === "team" ? "btn-gold" : "btn-ghost"} px-3 py-1 text-sm`} onClick={() => setView("team")}>
            Team
          </button>
        </div>
      </div>
      {view === "individual" ? (
        <>
          {state.leaderboard.length === 0 && <p className="opacity-60">No players yet</p>}
          {state.leaderboard.map((row) => (
            <div key={row.playerId} className="flex justify-between gap-2 border-b border-ivory/10 py-1">
              <span>
                <b className="inline-block w-14 text-gold">{ordinal(row.rank)}</b>
                {row.name}
                {row.team && <span className="opacity-60"> – {row.team}</span>}
              </span>
              <span className="font-mono text-sm">
                {row.points} pts · {row.correct} correct · {(row.totalTimeMs / 1000).toFixed(1)}s
              </span>
            </div>
          ))}
        </>
      ) : (
        <>
          <p className="mb-2 text-sm opacity-70">Each round the team scores its points ÷ the members who answered that round (right or wrong); rounds are added up. Team size and people sitting a round out don&apos;t matter.</p>
          {state.teamBoard.length === 0 && <p className="opacity-60">No team players yet</p>}
          {state.teamBoard.map((t) => (
            <div key={t.teamId} className="flex justify-between gap-2 border-b border-ivory/10 py-1">
              <span>
                <b className="inline-block w-14 text-gold">{ordinal(t.rank)}</b>
                {t.name} <span className="text-sm opacity-60">({t.members} {t.members === 1 ? "player" : "players"})</span>
              </span>
              <span className="font-mono text-sm">
                {Math.round(t.score)} score · {t.totalPoints} total
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function PlayersTab({ state, act }: { state: AdminState; act: Act }) {
  if (!state.session) return <p className="opacity-70">Create a game first.</p>;
  return (
    <section className="card p-5">
      <h2 className="mb-1 font-display text-2xl font-bold">Players</h2>
      <p className="mb-3 text-sm opacity-70">
        Reset device lets someone whose phone died rejoin with the same name on another phone and keep their score.
        Remove deletes the player and their score; they can join again as a new player.
      </p>
      {state.players.length === 0 && <p className="opacity-60">Nobody has joined yet.</p>}
      {state.players.map((p) => (
        <div key={p.id} className={`flex flex-wrap items-center gap-2 border-b border-ivory/10 py-2 ${p.kicked ? "opacity-50" : ""}`}>
          <span className="flex-1 font-bold">
            {p.name}
            {p.team && <span className="font-normal opacity-60"> – {p.team}</span>} {p.kicked && "(removed)"} {!p.hasDevice && !p.kicked && <span className="text-xs opacity-70">(no device)</span>}
          </span>
          {!p.kicked && (
            <>
              <button
                className="btn btn-ghost px-3 py-1 text-sm"
                onClick={() => {
                  const name = prompt("New name", p.name);
                  if (name) act("rename", { playerId: p.id, name });
                }}
              >
                Rename
              </button>
              <button className="btn btn-ghost px-3 py-1 text-sm" onClick={() => act("reset-device", { playerId: p.id }, `Let ${p.name} rejoin from another phone?`)}>
                Reset device
              </button>
              <button
                className="btn btn-red px-3 py-1 text-sm"
                onClick={() =>
                  act("kick", { playerId: p.id }, `Remove ${p.name} from the game? Their score is deleted. They can join again as a new player.`)
                }
              >
                Remove
              </button>
            </>
          )}
          {p.kicked && (
            // Removed with an older version of the app (they were hidden, not deleted).
            <button className="btn btn-red px-3 py-1 text-sm" onClick={() => act("kick", { playerId: p.id }, `Delete ${p.name} for good?`)}>
              Delete
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

type Api = (path: string, init?: RequestInit) => Promise<unknown>;

/** Shrink a photo in the browser (max 1200 px, JPEG) so uploads stay small and fast. */
async function resizeImage(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
  const blob = await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("Could not read image"))), "image/jpeg", 0.88));
  return { blob, w, h };
}

function FacesTab({ state, api, reload, setError }: { state: AdminState; api: Api; reload: () => Promise<void>; setError: (e: string | null) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [answer, setAnswer] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const preview = answer.trim() ? buildPattern(answer) : null;
  const photoUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  function pick(f: File | undefined | null) {
    if (!f) return;
    if (!f.type.startsWith("image/")) return setError("That file is not an image. Choose a JPG or PNG.");
    setError(null);
    setFile(f);
  }

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const { blob, w, h } = await resizeImage(file);
      const form = new FormData();
      form.append("file", new File([blob], "face.jpg", { type: "image/jpeg" }));
      form.append("answer", answer);
      form.append("imgW", String(w));
      form.append("imgH", String(h));
      await api("/api/admin/faces", { method: "POST", body: form });
      setFile(null);
      setAnswer("");
      if (fileRef.current) fileRef.current.value = "";
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    try {
      await api("/api/admin/faces", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  async function move(i: number, dir: -1 | 1) {
    const ids = state.faces.map((f) => f.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await patch({ order: ids });
  }

  async function remove(f: AdminFace) {
    if (!confirm(`Delete ${f.answer}?`)) return;
    try {
      await api(`/api/admin/faces?id=${f.id}`, { method: "DELETE" });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    }
  }

  return (
    <>
      <form onSubmit={upload} className="card space-y-3 p-5">
        <h2 className="font-display text-2xl font-bold">Add a face</h2>
        <label
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0]); }}
          className={`flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-4 transition ${
            dragging ? "border-yellow-300 bg-yellow-300/10" : "border-white/25 hover:border-yellow-300/70 hover:bg-white/5"
          }`}
        >
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          {photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file
            <img src={photoUrl} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
          ) : (
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-white/10 text-4xl">📷</span>
          )}
          <span className="min-w-0">
            <span className="block text-lg font-semibold">{file ? "Photo chosen ✓" : "Click to choose a photo"}</span>
            <span className="block truncate text-sm opacity-70">{file ? `${file.name} · click to change` : "or drag and drop it here (JPG or PNG)"}</span>
          </span>
        </label>
        <input className="input" placeholder="Official spelling, e.g. Leonardo DiCaprio" value={answer} onChange={(e) => setAnswer(e.target.value)} />
        {preview && (
          <p className="text-sm opacity-80">
            Boxes: {preview.pattern.map((w) => w.map((c) => (c.k === "F" ? c.c : "□")).join("")).join("  ")} ({preview.letters.length} letters)
          </p>
        )}
        <button className="btn btn-gold" disabled={!file || !answer.trim() || uploading}>
          {uploading ? "Uploading…" : "Add face"}
        </button>
        <p className="text-sm opacity-70">
          After adding, drag a box around the eyes on the photo below. Faces play in this order; tie-break faces come from the unused ones at the end.
        </p>
      </form>
      {state.faces.map((f, i) => (
        <FaceCard
          key={f.id}
          face={f}
          index={i}
          used={state.usedFaceIds.includes(f.id)}
          onPatch={(body) => patch({ id: f.id, ...body })}
          onMove={(d) => move(i, d)}
          onDelete={() => remove(f)}
        />
      ))}
    </>
  );
}

function FaceCard({
  face,
  index,
  used,
  onPatch,
  onMove,
  onDelete,
}: {
  face: AdminFace;
  index: number;
  used: boolean;
  onPatch: (body: Record<string, unknown>) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [crop, setCrop] = useState<Crop>(face.eyes_crop);
  const [answer, setAnswer] = useState(face.answer);
  const [dragging, setDragging] = useState(false);
  // Follow the saved crop when it changes on the server, but never while the host is dragging
  // (the page refreshes every 2 s, which used to reset the box mid-drag).
  const savedKey = JSON.stringify(face.eyes_crop);
  const [seenKey, setSeenKey] = useState(savedKey);
  if (savedKey !== seenKey && !dragging) {
    setSeenKey(savedKey);
    setCrop(face.eyes_crop);
  }

  return (
    <section className={`card grid gap-4 p-4 md:grid-cols-[360px_1fr] ${used ? "opacity-60" : ""}`}>
      <div>
        <CropEditor
          src={face.image_url}
          alt={face.answer}
          crop={crop}
          onChange={setCrop}
          onDragChange={setDragging}
          onCommit={(c) => onPatch({ eyes_crop: c })}
          onCancel={() => setCrop(face.eyes_crop)}
        />
        <p className="mt-1 text-xs opacity-60">Drag the box to move it, drag its edges or corners to resize, or drag outside it to draw a new one.</p>
      </div>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="font-display text-2xl font-bold text-gold">#{index + 1}</span>
          {used && <span className="rounded-full bg-ivory/15 px-2 text-xs">used this game</span>}
          <span className="ml-auto flex gap-1">
            <button className="btn btn-ghost px-3 py-1" onClick={() => onMove(-1)} aria-label="Move up">
              ↑
            </button>
            <button className="btn btn-ghost px-3 py-1" onClick={() => onMove(1)} aria-label="Move down">
              ↓
            </button>
            <button className="btn btn-red px-3 py-1" onClick={onDelete}>
              Delete
            </button>
          </span>
        </div>
        <input
          className="input"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          onBlur={() => answer.trim() !== face.answer && onPatch({ answer })}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={face.show_full_photo} onChange={(e) => onPatch({ show_full_photo: e.target.checked })} />
          Show the full photo instead of just the eyes
        </label>
        <p className="text-xs uppercase tracking-widest opacity-60">Big-screen preview</p>
        <EyesImage url={face.image_url} crop={crop.w > 0 ? crop : face.eyes_crop} imgW={face.img_w} imgH={face.img_h} full={face.show_full_photo} className="max-h-40 w-full" />
      </div>
    </section>
  );
}

type Mode = "draw" | "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const MIN_CROP = 0.03; // smallest box: 3% of the photo each way
const HANDLES: { mode: Mode; cls: string; cursor: string }[] = [
  { mode: "nw", cls: "-left-1.5 -top-1.5", cursor: "nwse-resize" },
  { mode: "n", cls: "left-1/2 -top-1.5 -translate-x-1/2", cursor: "ns-resize" },
  { mode: "ne", cls: "-right-1.5 -top-1.5", cursor: "nesw-resize" },
  { mode: "e", cls: "-right-1.5 top-1/2 -translate-y-1/2", cursor: "ew-resize" },
  { mode: "se", cls: "-right-1.5 -bottom-1.5", cursor: "nwse-resize" },
  { mode: "s", cls: "left-1/2 -bottom-1.5 -translate-x-1/2", cursor: "ns-resize" },
  { mode: "sw", cls: "-left-1.5 -bottom-1.5", cursor: "nesw-resize" },
  { mode: "w", cls: "-left-1.5 top-1/2 -translate-y-1/2", cursor: "ew-resize" },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Next crop for a drag from `start` to `p` (both in fractions of the photo), starting from `orig`. */
function dragCrop(mode: Mode, orig: Crop, start: { x: number; y: number }, p: { x: number; y: number }): Crop {
  if (mode === "draw") {
    return { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
  }
  const dx = p.x - start.x;
  const dy = p.y - start.y;
  if (mode === "move") {
    return { ...orig, x: clamp(orig.x + dx, 0, 1 - orig.w), y: clamp(orig.y + dy, 0, 1 - orig.h) };
  }
  let { x, y, w, h } = orig;
  if (mode.includes("w")) {
    const right = orig.x + orig.w;
    x = clamp(orig.x + dx, 0, right - MIN_CROP);
    w = right - x;
  }
  if (mode.includes("e")) w = clamp(orig.w + dx, MIN_CROP, 1 - orig.x);
  if (mode.includes("n")) {
    const bottom = orig.y + orig.h;
    y = clamp(orig.y + dy, 0, bottom - MIN_CROP);
    h = bottom - y;
  }
  if (mode.includes("s")) h = clamp(orig.h + dy, MIN_CROP, 1 - orig.y);
  return { x, y, w, h };
}

/** The photo at its full width with a crop box on top: move it, resize it from any edge or corner, or draw a new one. */
function CropEditor({
  src,
  alt,
  crop,
  onChange,
  onDragChange,
  onCommit,
  onCancel,
}: {
  src: string;
  alt: string;
  crop: Crop;
  onChange: (c: Crop) => void;
  onDragChange: (dragging: boolean) => void;
  onCommit: (c: Crop) => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: Mode; start: { x: number; y: number }; orig: Crop; last: Crop } | null>(null);

  const point = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  };

  function end(commit: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    onDragChange(false);
    if (commit && d.last.w >= MIN_CROP && d.last.h >= MIN_CROP) {
      if (JSON.stringify(d.last) !== JSON.stringify(d.orig)) onCommit(d.last);
    } else onCancel();
  }

  return (
    <div
      ref={box}
      className="relative cursor-crosshair touch-none select-none overflow-hidden rounded-xl"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const mode = ((e.target as HTMLElement).dataset.mode as Mode | undefined) ?? "draw";
        const start = point(e);
        const first = mode === "draw" ? { ...start, w: 0, h: 0 } : crop;
        drag.current = { mode, start, orig: crop, last: first };
        onDragChange(true);
        onChange(first);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.last = dragCrop(d.mode, d.orig, d.start, point(e));
        onChange(d.last);
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className="pointer-events-none block w-full" draggable={false} />
      <div
        data-mode="move"
        className="absolute cursor-move border-2 border-gold shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
        style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.w * 100}%`, height: `${crop.h * 100}%` }}
      >
        {/* Thirds guide, to line the eyes up */}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="border-[0.5px] border-gold/25" />
          ))}
        </div>
        {crop.w > 0 &&
          HANDLES.map((hd) => (
            <span
              key={hd.mode}
              data-mode={hd.mode}
              className={`absolute h-3 w-3 rounded-sm border border-pine bg-gold ${hd.cls}`}
              style={{ cursor: hd.cursor }}
            />
          ))}
      </div>
    </div>
  );
}
