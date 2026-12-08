"use client";
// Host page: make a team, get its QR code. Team members scan it to join the game in that team.
import { QRCodeCanvas } from "qrcode.react";
import { useCallback, useEffect, useRef, useState } from "react";
import HostLogin from "@/components/HostLogin";
import { Loader } from "@/components/Visuals";
import { APP_NAME, HOST_TEAM } from "@/lib/brand";
import { useHost } from "@/lib/useHost";
import { useOrigin } from "@/lib/useStored";

type Team = { id: string; name: string; code: string; members: number };

export default function QrGenerator() {
  const { pw, api } = useHost();
  const origin = useOrigin();
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!pw) return;
    try {
      const res = (await api("/api/admin/teams")) as { teams: Team[] };
      setTeams(res.teams);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    }
  }, [api, pw]);

  // Load now, then refresh member counts every 5 s.
  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(load, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const send = (method: string, body?: unknown, query = "") =>
    api(`/api/admin/teams${query}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (await run(() => send("POST", { name }))) setName("");
  }

  if (pw === undefined) return null;
  if (!pw) return <HostLogin />;

  const local = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(origin);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-24 print:max-w-none print:p-0">
      <header className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-display text-3xl font-bold gold-text">{APP_NAME} · Team QR codes</h1>
          <p className="text-xs uppercase tracking-widest opacity-60">{HOST_TEAM}</p>
        </div>
        <div className="flex gap-2">
          <a className="btn btn-ghost py-2" href="/admin">
            Host page
          </a>
          <button className="btn btn-gold py-2" disabled={!teams?.length} onClick={() => window.print()}>
            Print all
          </button>
        </div>
      </header>

      {local && (
        <p className="rounded-xl bg-amber-400/20 p-3 text-sm print:hidden">
          This page is open on <b>{origin}</b>, so the QR codes point there and phones cannot open them. Open this page on the
          live site address before printing or sharing the codes.
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-crimson/25 p-3 print:hidden" onClick={() => setError(null)}>
          {error}
        </p>
      )}

      <form onSubmit={add} className="card flex flex-wrap items-end gap-3 p-5 print:hidden">
        <label className="min-w-60 flex-1">
          <span className="mb-1 block text-sm opacity-80">New team name</span>
          <input className="input" value={name} maxLength={24} placeholder="e.g. Kitchen Crew" onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn btn-gold" disabled={busy || name.trim().length < 2}>
          Create QR code
        </button>
        <p className="w-full text-sm opacity-70">
          Each team gets its own QR code. Members scan it, type their name and join in that team. The codes keep working
          when you start a new game, so you only print them once.
        </p>
      </form>

      {!teams ? (
        <Loader className="py-16" label="Loading teams" />
      ) : teams.length === 0 ? (
        <p className="opacity-70 print:hidden">No teams yet. Create the first one above.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-2 print:gap-6">
          {teams.map((t) => (
            <TeamCard
              key={t.id}
              team={t}
              url={`${origin}/join?team=${t.code}`}
              busy={busy}
              onRename={(n) => run(() => send("PATCH", { id: t.id, name: n }))}
              onDelete={() => run(() => send("DELETE", undefined, `?id=${t.id}`))}
            />
          ))}
        </div>
      )}
    </main>
  );
}

function TeamCard({
  team,
  url,
  busy,
  onRename,
  onDelete,
}: {
  team: Team;
  url: string;
  busy: boolean;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const qrRef = useRef<HTMLCanvasElement>(null);

  /** Save a PNG: title, team name and the QR code, ready to print or send in a chat. */
  function download() {
    const qr = qrRef.current;
    if (!qr) return;
    const W = 1000;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = 1300;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#F5F1E6";
    g.fillRect(0, 0, W, canvas.height);
    g.fillStyle = "#0B1F1A";
    g.textAlign = "center";
    g.font = "bold 64px Georgia, serif";
    g.fillText(APP_NAME, W / 2, 110);
    g.font = "bold 80px system-ui, sans-serif";
    g.fillText(team.name, W / 2, 230, W - 80);
    g.imageSmoothingEnabled = false;
    g.drawImage(qr, 100, 290, 800, 800);
    g.font = "36px system-ui, sans-serif";
    g.fillText("Scan to join your team", W / 2, 1160);
    g.font = "28px system-ui, sans-serif";
    g.globalAlpha = 0.6;
    g.fillText(HOST_TEAM, W / 2, 1230);
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${team.name.replace(/[^\w-]+/g, "-")}-qr.png`;
    a.click();
  }

  return (
    <section className="card flex flex-col items-center gap-3 p-5 text-center print:break-inside-avoid print:border print:border-black print:bg-white print:text-black print:shadow-none">
      <p className="hidden text-sm font-bold uppercase tracking-widest print:block">{APP_NAME}</p>
      <h2 className="font-display text-3xl font-bold text-gold print:text-black">{team.name}</h2>
      <div className="rounded-2xl bg-ivory p-4">
        <QRCodeCanvas ref={qrRef} value={url} size={480} marginSize={2} bgColor="#F5F1E6" fgColor="#0B1F1A" style={{ width: 220, height: 220 }} />
      </div>
      <p className="hidden text-sm print:block">Scan to join your team · {HOST_TEAM}</p>
      <p className="break-all font-mono text-xs opacity-70 print:hidden">{url}</p>
      <p className="text-sm opacity-80 print:hidden">
        {team.members} {team.members === 1 ? "player" : "players"} in the current game
      </p>
      <div className="flex flex-wrap justify-center gap-2 print:hidden">
        <button className="btn btn-gold px-3 py-1 text-sm" onClick={download}>
          Download PNG
        </button>
        <button
          className="btn btn-ghost px-3 py-1 text-sm"
          disabled={busy}
          onClick={() => {
            const n = prompt("Team name", team.name);
            if (n && n.trim() !== team.name) onRename(n);
          }}
        >
          Rename
        </button>
        <button
          className="btn btn-red px-3 py-1 text-sm"
          disabled={busy}
          onClick={() =>
            confirm(
              `Delete ${team.name}? Its QR code stops working${team.members ? ` and its ${team.members} players stay in the game without a team` : ""}.`,
            ) && onDelete()
          }
        >
          Delete
        </button>
      </div>
    </section>
  );
}
