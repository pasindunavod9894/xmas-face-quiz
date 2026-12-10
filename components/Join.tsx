"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader, Snow } from "@/components/Visuals";
import { APP_NAME, HOST_TEAM } from "@/lib/brand";
import { writeStored } from "@/lib/useStored";

export const tokenKey = (code: string) => `xfq-token-${code.toUpperCase()}`;
/** The team this phone last joined, so a rejoin (e.g. after a reset) can pick it again. */
const TEAM_KEY = "xfq-team";

type TeamsInfo = { teams: { name: string; code: string }[]; session: { code: string; finished: boolean } | null };

export default function Join({ initialCode, initialTeam }: { initialCode: string; initialTeam: string }) {
  const router = useRouter();
  const [info, setInfo] = useState<TeamsInfo | null>(null);
  const [team, setTeam] = useState(initialTeam.toUpperCase());
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** This phone already joined the running game (one player per phone). */
  const [already, setAlready] = useState<{ name: string; team: string | null; code: string } | null>(null);

  // Load the teams and the running game. Already joined on this phone? Go straight back to the game.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/teams", { cache: "no-store" })
      .then((r) => r.json())
      .then(async (t: TeamsInfo) => {
        if (cancelled) return;
        if (!initialTeam) {
          const last = localStorage.getItem(TEAM_KEY);
          if (last && t.teams.some((x) => x.code === last)) setTeam(last);
        }
        // Check for an earlier join before showing the form, so a second QR cannot add a second player.
        const gameCode = (initialCode || t.session?.code || "").toUpperCase();
        const token = gameCode && localStorage.getItem(tokenKey(gameCode));
        if (token) {
          const s = await fetch(`/api/state?code=${encodeURIComponent(gameCode)}&token=${encodeURIComponent(token)}`)
            .then((r) => r.json())
            .catch(() => null);
          if (!cancelled && s?.me && !s.me.kicked) setAlready({ name: s.me.name, team: s.me.team, code: gameCode });
        }
        if (!cancelled) setInfo(t);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialCode, initialTeam, router]);

  const teams = info?.teams ?? [];
  const qrTeam = initialTeam ? teams.find((t) => t.code === initialTeam.toUpperCase()) : undefined;
  const badQr = !!initialTeam && !!info && !qrTeam;
  // The team decides nothing about the game: players join the running one (or ?code=…, when a phone rejoins).
  const gameCode = (initialCode || info?.session?.code || "").toUpperCase();

  async function submit(e?: React.FormEvent, override?: string) {
    e?.preventDefault();
    const finalName = (override ?? name).trim();
    setBusy(true);
    setError(null);
    setSuggestion(null);
    try {
      const res = await fetch("/api/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: initialCode || undefined,
          team,
          name: finalName,
          token: gameCode ? localStorage.getItem(tokenKey(gameCode)) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not join");
        if (json.suggestion) setSuggestion(json.suggestion);
        return;
      }
      writeStored("local", tokenKey(json.code), json.token);
      if (!json.alreadyJoined) writeStored("local", TEAM_KEY, team);
      router.push(`/play?code=${encodeURIComponent(json.code)}`);
    } catch {
      setError("No connection. Check your Wi-Fi or mobile data.");
    } finally {
      setBusy(false);
    }
  }

  const ready = name.trim().length >= 2 && teams.some((t) => t.code === team);

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-6">
      <Snow count={25} />
      <form onSubmit={submit} className="card relative z-10 w-full max-w-sm space-y-5 p-6">
        <div className="text-center">
          <h1 className="font-display text-4xl font-extrabold gold-text">{APP_NAME}</h1>
          <p className="mt-1 opacity-80">Christmas party quiz</p>
          <p className="mt-1 text-xs uppercase tracking-widest opacity-60">by {HOST_TEAM}</p>
        </div>
        {!info ? (
          <Loader className="py-6" size={96} label="Loading" />
        ) : already ? (
          <div className="space-y-4 text-center">
            <p className="text-lg">
              You&apos;re already playing as <b className="text-gold">{already.name}</b>
              {already.team && (
                <>
                  {" "}
                  in <b className="text-gold">{already.team}</b>
                </>
              )}
              .
            </p>
            <p className="text-sm opacity-70">One player per phone. To change your name or team, ask the host.</p>
            <button type="button" className="btn btn-gold w-full text-lg" onClick={() => router.replace(`/play?code=${encodeURIComponent(already.code)}`)}>
              Back to the game
            </button>
          </div>
        ) : teams.length === 0 ? (
          <p className="rounded-xl bg-black/30 p-4 text-center">
            The teams are not set up yet. Ask the host, then scan your team&apos;s QR code.
          </p>
        ) : (
          <>
            {qrTeam && (
              <div className="rounded-xl bg-black/30 p-3 text-center">
                <p className="text-sm opacity-70">Your team</p>
                <p className="font-display text-2xl font-bold text-gold">{qrTeam.name}</p>
              </div>
            )}
            {badQr && (
              <p className="rounded-lg bg-crimson/20 p-3 text-sm">
                This team QR code is not valid any more. Pick your team below, or ask the host for your team&apos;s QR code.
              </p>
            )}
            {!qrTeam && (
              <label className="block">
                <span className="mb-1 block text-sm opacity-80">Your team</span>
                <select className="input text-lg" value={team} onChange={(e) => setTeam(e.target.value)}>
                  <option value="">Choose your team…</option>
                  {teams.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block">
              <span className="mb-1 block text-sm opacity-80">Your name</span>
              <input
                className="input text-xl"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={16}
                placeholder="Your first name"
                autoComplete="nickname"
                autoFocus
              />
            </label>
            {!info.session && <p className="text-center text-sm opacity-70">The game has not started yet. You can join as soon as the host opens it.</p>}
            {error && <p className="rounded-lg bg-crimson/20 p-3 text-sm">{error}</p>}
            {suggestion && (
              <button type="button" className="btn btn-ghost w-full" onClick={() => { setName(suggestion); submit(undefined, suggestion); }}>
                Join as “{suggestion}”
              </button>
            )}
            <button className="btn btn-gold w-full text-lg" disabled={busy || !ready}>
              {busy ? "Joining…" : "Join the game"}
            </button>
          </>
        )}
      </form>
    </main>
  );
}
