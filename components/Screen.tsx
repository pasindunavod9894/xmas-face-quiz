"use client";
// The big screen on the projector: lobby with QR, the eyes + boxes during a round, results, final leaderboard.
import confetti from "canvas-confetti";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useState } from "react";
import Boxes from "@/components/Boxes";
import { EyesImage, Loader, Ring, Snow, baubleColour } from "@/components/Visuals";
import { APP_NAME, HOST_TEAM } from "@/lib/brand";
import { ordinal } from "@/lib/scoring";
import type { ScreenState } from "@/lib/types";
import { useGame, useTicker } from "@/lib/useGame";
import { useOrigin } from "@/lib/useStored";

export default function Screen({ code }: { code: string | null }) {
  const { data, error, now } = useGame<ScreenState>(code ? `/api/screen?code=${encodeURIComponent(code)}` : "/api/screen", {
    pollMs: 1500,
  });
  useTicker(200);
  const origin = useOrigin();

  if (!data) {
    return (
      <Shell>
        <Loader className="m-auto" size={180} label={error ? `${error} · retrying` : "Getting the game ready"} />
      </Shell>
    );
  }
  if (!data.session) {
    return (
      <Shell>
        <div className="m-auto text-center">
          <Title />
          <p className="mt-6 text-2xl opacity-80">No game yet. The host creates one on the admin page.</p>
          <p className="mt-2 font-mono text-gold">{origin}/admin</p>
        </div>
      </Shell>
    );
  }
  const joinUrl = `${origin}/join?code=${data.session.code}`;
  const t = now();

  return (
    <Shell>
      {data.phase === "lobby" && <Lobby data={data} joinUrl={joinUrl} />}
      {data.phase === "ready" && data.round && <Ready data={data} msLeft={data.round.startedAt - t} />}
      {(data.phase === "typing" || data.phase === "closing") && data.round && (
        <Question data={data} msLeft={data.round.endsAt - t} />
      )}
      {data.phase === "results" && <Results data={data} />}
      {data.phase === "final" && <Final data={data} />}
      {data.phase !== "lobby" && data.phase !== "final" && (
        <div className="fixed bottom-4 right-5 flex items-center gap-3 rounded-xl bg-black/40 px-3 py-2 text-sm">
          {data.teamsEnabled ? (
            <span className="opacity-80">Late? Scan your team&apos;s QR code to join</span>
          ) : (
            <>
              {origin && <QRCodeSVG value={joinUrl} size={56} bgColor="transparent" fgColor="#F5F1E6" />}
              <span className="opacity-80">
                Late? Join with code <b className="font-mono text-gold">{data.session.code}</b>
              </span>
            </>
          )}
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-screen flex-col overflow-hidden px-[4vw] py-[3vh]">
      <Snow />
      <div className="relative z-10 flex flex-1 flex-col">{children}</div>
    </main>
  );
}

function Title() {
  return (
    <div className="text-center">
      <h1 className="font-display text-[5.5vw] font-extrabold leading-none gold-text">{APP_NAME}</h1>
      <p className="mt-2 text-lg uppercase tracking-[0.3em] opacity-60">by {HOST_TEAM}</p>
    </div>
  );
}

function Lobby({ data, joinUrl }: { data: ScreenState; joinUrl: string }) {
  if (data.teamsEnabled) return <TeamLobby data={data} joinUrl={joinUrl} />;
  return (
    <div className="grid flex-1 grid-cols-[auto_1fr] items-center gap-[4vw]">
      <div className="flex flex-col items-center gap-5">
        <Title />
        <p className="text-xl opacity-80">Scan to join the Christmas quiz</p>
        <div className="rounded-3xl bg-ivory p-5 shadow-[0_0_80px_rgba(212,175,55,0.35)]">
          <QRCodeSVG value={joinUrl} size={Math.round(Math.min(typeof window !== "undefined" ? window.innerHeight : 800, 900) * 0.42)} bgColor="#F5F1E6" fgColor="#0B1F1A" />
        </div>
        <p className="text-2xl">
          or go to <span className="font-mono text-gold">{joinUrl.replace(/^https?:\/\//, "").split("/")[0]}</span> · code{" "}
          <span className="font-mono text-4xl font-extrabold tracking-widest text-gold">{data.session!.code}</span>
        </p>
      </div>
      <div className="card flex h-[78vh] flex-col p-6">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="font-display text-4xl font-bold">Players</h2>
          <span className="font-display text-5xl font-extrabold text-gold">{data.players.length}</span>
        </div>
        <div className="flex flex-wrap content-start gap-3 overflow-hidden">
          {data.players.map((p, i) => (
            <span
              key={p.id}
              className="pop-in rounded-full px-4 py-2 text-xl font-bold text-pine"
              style={{ background: baubleColour(i) }}
            >
              {p.name}
            </span>
          ))}
          {data.players.length === 0 && <p className="text-xl opacity-60">Waiting for the first player…</p>}
        </div>
      </div>
    </div>
  );
}

/** Lobby when the host has made teams: players scan their own team's QR code. */
function TeamLobby({ data, joinUrl }: { data: ScreenState; joinUrl: string }) {
  // Every team gets a card (even before anyone joins), newest players first.
  const groups = new Map<string, string[]>(data.teams.map((t) => [t, []]));
  for (const p of [...data.players].reverse()) {
    const key = p.team ?? "No team";
    groups.set(key, [...(groups.get(key) ?? []), p.name]);
  }
  const cards = [...groups.entries()];
  // Cards share the panel evenly; each shows as many names as fit and a "+N more" chip for the rest.
  const n = Math.max(1, cards.length);
  const cols = n === 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  const perCard = n === 1 ? 48 : Math.max(4, Math.floor(48 / n));
  const small = n > 4;
  const host = joinUrl.replace(/^https?:\/\//, "").split("/")[0];
  return (
    <div className="grid flex-1 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-[4vw]">
      <div className="flex flex-col items-center gap-6 text-center">
        <Title />
        <div className="rounded-3xl bg-ivory/10 p-8 shadow-[0_0_80px_rgba(212,175,55,0.25)]">
          <p className="font-display text-5xl font-bold leading-tight">Scan your team&apos;s QR code to join</p>
        </div>
        <p className="text-xl opacity-70">
          No QR code? Go to <span className="font-mono text-gold">{host}/join</span> and pick your team
        </p>
      </div>
      <div className="card flex h-[78vh] flex-col p-6">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="font-display text-4xl font-bold">
            Players <span className="text-2xl font-normal opacity-60">in {data.teams.length} teams</span>
          </h2>
          <span className="font-display text-5xl font-extrabold text-gold">{data.players.length}</span>
        </div>
        <div
          className="grid min-h-0 flex-1 gap-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
        >
          {cards.map(([team, names], ti) => {
            const shown = names.length > perCard ? names.slice(0, perCard - 1) : names;
            const more = names.length - shown.length;
            return (
              <div key={team} className="flex min-h-0 flex-col overflow-hidden rounded-2xl bg-black/25 p-3">
                <p
                  className={`mb-2 flex items-baseline justify-between gap-2 font-display font-bold ${small ? "text-xl" : "text-2xl"}`}
                  style={{ color: baubleColour(ti) }}
                >
                  <span className="truncate">{team}</span>
                  <span className={`shrink-0 ${small ? "text-2xl" : "text-3xl"}`}>{names.length}</span>
                </p>
                <div className="flex flex-wrap content-start gap-1.5 overflow-hidden">
                  {shown.map((name) => (
                    <span
                      key={name}
                      className={`pop-in rounded-full bg-ivory/90 font-bold text-pine ${small ? "px-2.5 py-0.5 text-base" : "px-3 py-1 text-lg"}`}
                    >
                      {name}
                    </span>
                  ))}
                  {more > 0 && (
                    <span className={`rounded-full bg-ivory/20 font-bold ${small ? "px-2.5 py-0.5 text-base" : "px-3 py-1 text-lg"}`}>
                      +{more} more
                    </span>
                  )}
                  {names.length === 0 && <span className="text-base opacity-50">Waiting for players…</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function RoundLabel({ data }: { data: ScreenState }) {
  const r = data.round!;
  return r.suddenDeath ? (
    <span className="text-crimson">Sudden death: {r.eligibleNames.join(" vs ")}</span>
  ) : (
    <span>
      Round {r.number} <span className="opacity-60">of {r.totalFaces}</span>
    </span>
  );
}

function Ready({ data, msLeft }: { data: ScreenState; msLeft: number }) {
  const n = Math.max(1, Math.ceil(msLeft / 1000));
  return (
    <div className="m-auto text-center">
      <p className="font-display text-5xl font-bold">
        <RoundLabel data={data} />
      </p>
      <p key={n} className="pop-in mt-6 font-display text-[22vh] font-extrabold leading-none gold-text">
        {n}
      </p>
      <p className="mt-4 text-3xl opacity-80">Eyes on the screen…</p>
    </div>
  );
}

function Question({ data, msLeft }: { data: ScreenState; msLeft: number }) {
  const r = data.round!;
  const letters = useMemo(() => {
    const arr = Array.from({ length: r.letterCount }, () => "");
    for (const [i, ch] of Object.entries(r.hints)) arr[Number(i)] = ch;
    return arr;
  }, [r.letterCount, r.hints]);
  const locked = useMemo(() => new Set(Object.keys(r.hints).map(Number)), [r.hints]);
  const total = (data.session!.roundSeconds ?? 30) * 1000;
  const voters = r.suddenDeath ? r.eligibleNames.length : data.players.length;
  return (
    <div className="flex flex-1 flex-col items-center gap-[3vh]">
      <div className="flex w-full items-center justify-between font-display text-3xl font-bold">
        <RoundLabel data={data} />
        <span className="text-2xl font-normal">
          <b className="text-gold">{r.answered}</b> of {voters} answered
        </span>
      </div>
      <div className="flex w-full flex-1 items-center justify-center gap-[3vw]">
        <EyesImage
          key={r.id}
          url={r.imageUrl}
          crop={r.crop}
          imgW={r.imgW}
          imgH={r.imgH}
          full={r.showFull}
          className={`fade-in ${r.showFull ? "max-h-[52vh]" : "w-[62vw] max-h-[42vh]"}`}
        />
        <Ring msLeft={msLeft} totalMs={total} size={Math.round(Math.min(220, (typeof window !== "undefined" ? window.innerHeight : 800) * 0.22))} />
      </div>
      <Boxes pattern={r.pattern} letters={letters} locked={locked} size="screen" />
      <p className="h-8 text-2xl opacity-80">
        {data.phase === "closing"
          ? "Time's up! Checking answers…"
          : msLeft <= 15000
            ? "Hints are dropping in…"
            : "Type the name on your phone"}
      </p>
    </div>
  );
}

function Results({ data }: { data: ScreenState }) {
  const r = data.round;
  const res = data.results;
  if (!r || !res) return <Loader className="m-auto" size={180} label="Scoring" />;
  const voters = r.suddenDeath ? r.eligibleNames.length : data.players.length;
  return (
    <div className="grid flex-1 grid-cols-[1.1fr_1fr] gap-[3vw]">
      <div className="flex flex-col items-center gap-4">
        <p className="self-start font-display text-3xl font-bold">
          <RoundLabel data={data} />
        </p>
        <EyesImage url={r.imageUrl} crop={r.crop} imgW={r.imgW} imgH={r.imgH} full className="pop-in max-h-[46vh]" />
        <p className="slide-up font-display text-6xl font-extrabold gold-text">{res.answer}</p>
        <p className="text-2xl opacity-85">
          <b className="text-gold">{res.correctCount}</b> of {voters} got it
        </p>
        <div className="card w-full p-4">
          <p className="mb-2 text-lg uppercase tracking-widest opacity-60">Fastest</p>
          {res.fastest.length === 0 && <p className="text-xl opacity-70">Nobody got this one!</p>}
          {res.fastest.map((f, i) => (
            <div key={f.name} className="slide-up flex justify-between py-1 text-2xl" style={{ animationDelay: `${i * 0.12}s` }}>
              <span>
                {i + 1}. {f.name}
                {f.team && <span className="text-lg opacity-60"> – {f.team}</span>}{" "}
                {f.result === "close" && <span className="text-base text-amber-300">partly</span>}
              </span>
              <span className="font-mono">
                {f.seconds.toFixed(1)}s · <b className="text-gold">+{f.points}</b>
              </span>
            </div>
          ))}
        </div>
      </div>
      <Boards data={data} />
    </div>
  );
}

/** How many places the big screen shows. */
const TOP = 10;

type BoardRow = { key: string; rank: number; name: string; sub: string | null; points: number; unit?: string; prevRank: number | null };
type View = "individual" | "team";

function individualRows(data: ScreenState): BoardRow[] {
  return data.leaderboard.map((r) => ({ key: r.playerId, rank: r.rank, name: r.name, sub: r.team, points: r.points, prevRank: r.prevRank }));
}

function teamRows(data: ScreenState): BoardRow[] {
  return data.teamBoard.map((t) => ({
    key: t.teamId,
    rank: t.rank,
    name: t.name,
    sub: `${t.members} ${t.members === 1 ? "player" : "players"}`,
    points: Math.round(t.avgPoints),
    unit: "avg",
    prevRank: t.prevRank,
  }));
}

/**
 * Individual / Team tabs. The screen flips between them every 12 s on its own,
 * until someone clicks a tab (then it stays where they put it).
 */
function useBoardView(hasTeams: boolean): [View, (v: View) => void] {
  const [view, setView] = useState<View>("individual");
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (!hasTeams || manual) return;
    const id = setInterval(() => setView((v) => (v === "individual" ? "team" : "individual")), 12000);
    return () => clearInterval(id);
  }, [hasTeams, manual]);
  const pick = (v: View) => {
    setManual(true);
    setView(v);
  };
  return [hasTeams ? view : "individual", pick];
}

function Tabs({ view, onPick }: { view: View; onPick: (v: View) => void }) {
  return (
    <div className="flex gap-2 rounded-full bg-black/30 p-1 text-xl">
      {(["individual", "team"] as const).map((v) => (
        <button
          key={v}
          onClick={() => onPick(v)}
          className={`rounded-full px-5 py-1 font-bold transition ${view === v ? "bg-gold text-pine" : "opacity-70 hover:opacity-100"}`}
        >
          {v === "individual" ? "Individual" : "Team"}
        </button>
      ))}
    </div>
  );
}

function Boards({ data }: { data: ScreenState }) {
  const [view, pick] = useBoardView(data.teamBoard.length > 0);
  const rows = view === "team" ? teamRows(data) : individualRows(data);
  return (
    <div className="card flex flex-col p-6">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="font-display text-4xl font-bold">{view === "team" ? "Team performance" : "Leaderboard"}</h2>
        {data.teamBoard.length > 0 && <Tabs view={view} onPick={pick} />}
      </div>
      {view === "team" && <p className="-mt-1 mb-2 text-lg opacity-60">Average points per team member</p>}
      <BoardList key={view} rows={rows} all={rows} limit={TOP} />
    </div>
  );
}

/** `all` is the whole board (for "=" on shared places); `rows` are the ones to draw. */
function BoardList({ rows, all, limit }: { rows: BoardRow[]; all: BoardRow[]; limit: number }) {
  return (
    <>
      {rows.slice(0, limit).map((row, i) => {
        const move = row.prevRank === null ? 0 : row.prevRank - row.rank;
        const shared = all.filter((r) => r.rank === row.rank).length > 1;
        return (
          <div
            key={row.key}
            className="slide-up flex items-center justify-between gap-4 border-b border-ivory/10 py-2 text-2xl"
            style={{ animationDelay: `${i * 0.07}s` }}
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="w-16 shrink-0 font-display font-bold text-gold">
                {shared ? "=" : ""}
                {ordinal(row.rank)}
              </span>
              <span className="truncate">
                {row.name}
                {row.sub && <span className="text-xl opacity-60"> – {row.sub}</span>}
              </span>
              {move > 0 && <span className="text-base text-emerald-400">▲{move}</span>}
              {move < 0 && <span className="text-base text-crimson">▼{-move}</span>}
            </span>
            <span className="shrink-0 font-mono font-bold">
              {row.points}
              {row.unit && <span className="ml-1 text-base font-normal opacity-60">{row.unit}</span>}
            </span>
          </div>
        );
      })}
      {rows.length === 0 && <p className="text-xl opacity-60">No scores yet</p>}
    </>
  );
}

function Final({ data }: { data: ScreenState }) {
  useEffect(() => {
    const end = Date.now() + 4000;
    const colors = ["#D4AF37", "#C8343B", "#2E8B57", "#F5F1E6"];
    const frame = () => {
      confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0 }, colors });
      confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1 }, colors });
      if (Date.now() < end) requestAnimationFrame(frame);
    };
    frame();
  }, []);
  const hasTeams = data.teamBoard.length > 0;
  const [view, pick] = useBoardView(hasTeams);
  const rows = view === "team" ? teamRows(data) : individualRows(data);
  const top = rows.slice(0, 3);
  const tie = view === "individual" && data.leaderboard.filter((r) => r.rank === 1).length > 1;
  const podium = [top[1], top[0], top[2]];
  const heights = ["h-[20vh]", "h-[27vh]", "h-[14vh]"];
  return (
    <div className="flex flex-1 flex-col items-center gap-5">
      <Title />
      {hasTeams && <Tabs view={view} onPick={pick} />}
      {view === "team" && <p className="-mt-2 text-xl opacity-70">Teams ranked on average points per member</p>}
      {tie && <p className="text-3xl text-crimson">Tie for 1st place! Sudden death coming up…</p>}
      <div key={view} className="flex items-end gap-6">
        {podium.map((row, i) =>
          row ? (
            <div key={row.key} className="pop-in flex w-[18vw] flex-col items-center" style={{ animationDelay: `${0.4 * (2 - i)}s` }}>
              <p className="text-center font-display text-4xl font-bold">{row.name}</p>
              {row.sub && <p className="text-center text-xl opacity-70">{row.sub}</p>}
              <p className="mb-2 font-mono text-2xl text-gold">
                {row.points}
                {row.unit && <span className="ml-1 text-base opacity-70">{row.unit}</span>}
              </p>
              <div className={`flex w-full items-start justify-center rounded-t-2xl bg-gradient-to-b from-gold to-[#7d6420] pt-4 ${heights[i]}`}>
                <span className="font-display text-6xl font-extrabold text-pine">{ordinal(row.rank)}</span>
              </div>
            </div>
          ) : (
            <div key={i} className="w-[18vw]" />
          ),
        )}
      </div>
      {rows.length > 3 && (
        <div className="card w-[60vw] p-6">
          <h2 className="mb-3 font-display text-3xl font-bold">Also in the top {TOP}</h2>
          <BoardList key={view} rows={rows.slice(3)} all={rows} limit={TOP - 3} />
        </div>
      )}
    </div>
  );
}
