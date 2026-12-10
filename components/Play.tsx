"use client";
// The player's phone: waiting room, letter boxes with a 30 s timer, results and final rank.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import Boxes from "@/components/Boxes";
import { tokenKey } from "@/components/Join";
import { Loader, Snow } from "@/components/Visuals";
import { ordinal } from "@/lib/scoring";
import type { PlayerState } from "@/lib/types";
import { initTyping, overlayHints, resolveCursor, typingReducer } from "@/lib/typing";
import { useGame, useTicker } from "@/lib/useGame";
import { useStoredValue, writeStored } from "@/lib/useStored";

const SENTINEL = "__"; // the hidden input always holds this, so backspace is detectable on every keyboard

export default function Play({ code }: { code: string }) {
  const router = useRouter();
  // undefined while rendering on the server, null when this phone has not joined
  const token = useStoredValue("local", code ? tokenKey(code) : null);

  useEffect(() => {
    if (token === null) router.replace(`/join${code ? `?code=${encodeURIComponent(code)}` : ""}`);
  }, [token, code, router]);

  const url = token ? `/api/state?code=${encodeURIComponent(code)}&token=${encodeURIComponent(token)}` : null;
  const { data, error, now } = useGame<PlayerState>(url, { pollMs: 3000, jitterMs: 400 });
  useTicker(200);

  // Token no longer valid (new game, or host reset this device) → back to the join page.
  useEffect(() => {
    if (data && data.session && !data.me && token) {
      writeStored("local", tokenKey(code), null);
      router.replace(`/join?code=${encodeURIComponent(code)}`);
    }
  }, [data, token, code, router]);

  if (!data)
    return (
      <Centered>
        <Loader label={error ? "Reconnecting" : "Connecting"} />
        {error && <p className="mt-3 text-sm opacity-60">{error}</p>}
      </Centered>
    );
  if (data.error === "no-game")
    return (
      <Centered>
        <p>No game found with code {code}.</p>
        <button className="btn btn-gold mt-4" onClick={() => router.replace("/join")}>
          Enter a code
        </button>
      </Centered>
    );
  if (!data.me)
    return (
      <Centered>
        <Loader label="Connecting" />
      </Centered>
    );
  if (data.me.kicked) return <Centered>The host removed you from this game.</Centered>;

  const t = now();
  const r = data.round;
  switch (data.phase) {
    case "lobby":
      return (
        <Centered>
          <p className="font-display text-3xl font-bold">You&apos;re in, {data.me.name}!</p>
          {data.me.team && (
            <p className="mt-2 text-lg">
              Team <b className="text-gold">{data.me.team}</b>
            </p>
          )}
          <p className="mt-3 opacity-80">Waiting for the host to start. Keep this screen open.</p>
          <p className="mt-8 text-sm opacity-60">Each round: look at the eyes on the big screen and type who it is.</p>
        </Centered>
      );
    case "ready":
      return (
        <Centered me={data.me}>
          <p className="text-xl opacity-80">{r?.suddenDeath ? "Sudden death!" : `Round ${r?.number}`}</p>
          <p key={Math.ceil(((r?.startedAt ?? t) - t) / 1000)} className="pop-in font-display text-8xl font-extrabold gold-text">
            {Math.max(1, Math.ceil(((r?.startedAt ?? t) - t) / 1000))}
          </p>
          <p className="mt-2 opacity-80">Eyes on the big screen</p>
        </Centered>
      );
    case "typing":
    case "closing":
      if (!r)
        return (
          <Centered me={data.me}>
            <Loader label="Loading round" />
          </Centered>
        );
      if (!r.canAnswer)
        return (
          <Centered me={data.me}>
            <p className="font-display text-3xl font-bold text-crimson">Sudden death</p>
            <p className="mt-3">{r.eligibleNames.join(" vs ")} are battling for 1st place. Watch the big screen!</p>
          </Centered>
        );
      return <Typing key={r.id} data={data} code={code} token={token!} now={now} />;
    case "results":
      return <ResultsView data={data} />;
    case "final":
      return (
        <Centered me={data.me}>
          <p className="font-display text-4xl font-extrabold gold-text">Game over!</p>
          {data.results?.rank ? (
            <>
              <p className="mt-6 text-xl">You finished</p>
              <p className="font-display text-7xl font-extrabold">{ordinal(data.results.rank)}</p>
              <p className="mt-2 opacity-80">
                of {data.results.playerCount} with <b className="text-gold">{data.results.totalPoints}</b> points
              </p>
              {data.results.teamRank && (
                <p className="mt-4 text-lg">
                  {data.me.team} finished <b className="text-gold">{ordinal(data.results.teamRank)}</b> of {data.results.teamCount} teams
                </p>
              )}
            </>
          ) : (
            <p className="mt-4">Thanks for playing!</p>
          )}
          <p className="mt-8 opacity-70">Merry Christmas! 🎄</p>
        </Centered>
      );
  }
}

type Me = { name: string; team: string | null } | null | undefined;

/** Small tag with the player's name and team, so everyone can see whose phone this is. */
function NameTag({ me, className = "" }: { me: Me; className?: string }) {
  if (!me) return null;
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/35 px-3 py-1 text-sm ${className}`}>
      <span className="truncate font-bold">{me.name}</span>
      {me.team && <span className="truncate opacity-70">· {me.team}</span>}
    </span>
  );
}

function Centered({ children, me }: { children: React.ReactNode; me?: Me }) {
  return (
    <main className="relative flex min-h-[100dvh] flex-col items-center justify-center px-6 text-center">
      <Snow count={20} />
      {me && <NameTag me={me} className="absolute left-1/2 top-4 z-10 -translate-x-1/2" />}
      <div className="relative z-10">{children}</div>
    </main>
  );
}

function Typing({ data, code, token, now }: { data: PlayerState; code: string; token: string; now: () => number }) {
  const r = data.round!;
  const total = (data.session?.roundSeconds ?? 30) * 1000;
  const locked = useMemo(() => new Set(Object.keys(r.hints).map(Number)), [r.hints]);

  const [typing, dispatch] = useReducer(typingReducer, undefined, () =>
    initTyping(r.letterCount, data.myAnswer?.letters ?? [], r.hints),
  );
  // What the boxes show and what gets sent: typed letters with the hint letters laid over them.
  const letters = useMemo(() => overlayHints(typing.typed, r.hints), [typing.typed, r.hints]);
  const cursor = resolveCursor(typing, locked);

  const [submitted, setSubmitted] = useState(!!data.myAnswer?.submitted);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoSent = useRef(false);
  const dirty = useRef(false);
  const latest = useRef(letters);

  // Keep the latest letters for sending (runs before the auto-submit effect below).
  useEffect(() => {
    latest.current = letters;
  }, [letters]);

  const msLeft = r.endsAt - now();
  const open = !submitted && msLeft > 0;

  // A short buzz when a hint wave arrives.
  const hintCount = locked.size;
  useEffect(() => {
    if (hintCount > 0) navigator.vibrate?.(60);
  }, [hintCount]);

  const send = useCallback(
    async (final: boolean) => {
      try {
        const res = await fetch("/api/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, token, roundId: r.id, letters: latest.current, final }),
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok && (final || json.locked)) setSubmitted(true);
        if (!res.ok && final) setMsg(json.error ?? "Could not send");
        return res.ok;
      } catch {
        if (final) setMsg("No connection. Your last saved answer will count.");
        return false;
      }
    },
    [code, token, r.id],
  );

  // Save a draft at most once a second while typing.
  useEffect(() => {
    if (!dirty.current || !open) return;
    const id = setTimeout(() => {
      dirty.current = false;
      send(false);
    }, 1000);
    return () => clearTimeout(id);
  }, [typing.typed, open, send]);

  // Auto-submit at zero.
  useEffect(() => {
    if (!submitted && !autoSent.current && msLeft <= 0) {
      autoSent.current = true;
      send(true);
      inputRef.current?.blur();
    }
  });

  async function submitNow() {
    if (!open) return;
    setSaving(true);
    await send(true);
    setSaving(false);
    inputRef.current?.blur();
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!open) return;
    const v = e.target.value;
    dirty.current = true;
    if (v.length < SENTINEL.length) dispatch({ type: "back", locked });
    else {
      const added = v.startsWith(SENTINEL) ? v.slice(SENTINEL.length) : v.replace(/_/g, "");
      for (const ch of Array.from(added)) dispatch({ type: "char", ch, locked });
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      submitNow();
    } else if (e.key === "ArrowLeft") {
      dispatch({ type: "move", dir: -1, locked });
    } else if (e.key === "ArrowRight") {
      dispatch({ type: "move", dir: 1, locked });
    }
  }

  function tapBox(i: number) {
    if (!open) return;
    dispatch({ type: "tap", index: i, locked });
    inputRef.current?.focus();
  }

  const secs = Math.ceil(Math.max(0, msLeft) / 1000);
  const filled = letters.filter((c, i) => c && !locked.has(i)).length; // typed letters, not hints
  return (
    <main className="relative flex min-h-[100dvh] flex-col px-4 pb-4 pt-3" onClick={() => open && inputRef.current?.focus()}>
      <div className="flex items-center justify-between text-sm">
        <span className="flex min-w-0 flex-col items-start gap-1">
          <span className="opacity-80">{r.suddenDeath ? "Sudden death" : `Round ${r.number}`}</span>
          <NameTag me={data.me} className="text-xs" />
        </span>
        <span className={`font-display text-3xl font-extrabold ${secs <= 10 ? "text-crimson" : "text-gold"}`}>{secs}s</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-ivory/15">
        <div
          className={`h-full rounded-full ${secs <= 10 ? "bg-crimson" : "bg-gold"}`}
          style={{ width: `${Math.max(0, Math.min(1, msLeft / total)) * 100}%`, transition: "width 0.2s linear" }}
        />
      </div>

      <div className="flex flex-1 flex-col items-center justify-center gap-5 py-4">
        <p className="text-center text-sm opacity-80">
          {submitted
            ? "Locked in! Waiting for the timer…"
            : msLeft <= 0
              ? "Time's up!"
              : Object.keys(r.hints).length > 0
                ? "Hints are dropping in…"
                : "Who is it? Type the name"}
        </p>
        <Boxes pattern={r.pattern} letters={letters} locked={locked} cursor={open && focused ? cursor : null} onTap={tapBox} />
        {open && !focused && <p className="animate-pulse text-sm text-gold">Tap the boxes to start typing</p>}
        {msg && <p className="text-sm text-crimson">{msg}</p>}
      </div>

      <input
        ref={inputRef}
        value={SENTINEL}
        onChange={onChange}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          setFocused(true);
          e.target.setSelectionRange(SENTINEL.length, SENTINEL.length);
        }}
        onBlur={() => setFocused(false)}
        className="absolute -left-[9999px] h-px w-px opacity-0"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        inputMode="text"
        enterKeyHint="done"
        aria-label="Type your answer"
        disabled={!open}
      />

      <button
        className="btn btn-gold w-full text-lg"
        disabled={!open || saving || filled === 0}
        onClick={(e) => {
          e.stopPropagation();
          submitNow();
        }}
      >
        {submitted ? "Answer locked in ✓" : saving ? "Sending…" : "Submit (final)"}
      </button>
    </main>
  );
}

function ResultsView({ data }: { data: PlayerState }) {
  const res = data.results;
  if (!res)
    return (
      <Centered me={data.me}>
        <Loader label="Checking answers" />
      </Centered>
    );
  const badge = {
    correct: { text: `Correct! +${res.points}`, cls: "bg-emerald-500/25 text-emerald-300" },
    close: { text: `Partly right! +${res.points}`, cls: "bg-amber-400/20 text-amber-300" },
    wrong: { text: `Not quite · +${res.points} for trying`, cls: "bg-crimson/25 text-red-200" },
    blank: { text: "No answer", cls: "bg-ivory/10 text-ivory" },
  }[res.result ?? "blank"];
  return (
    <Centered me={data.me}>
      <p className={`pop-in inline-block rounded-2xl px-5 py-3 font-display text-3xl font-extrabold ${badge.cls}`}>{badge.text}</p>
      <p className="mt-6 opacity-70">It was</p>
      <p className="font-display text-4xl font-extrabold gold-text">{res.answer}</p>
      {res.typedText && res.result !== "correct" && (
        <p className="mt-3 font-mono text-sm opacity-70">You typed: {res.typedText}</p>
      )}
      {res.rank && (
        <p className="mt-8 text-xl">
          You&apos;re <b className="text-gold">{ordinal(res.rank)}</b> of {res.playerCount} · {res.totalPoints} pts
        </p>
      )}
      {res.teamRank && data.me?.team && (
        <p className="mt-2 opacity-85">
          {data.me.team} is <b className="text-gold">{ordinal(res.teamRank)}</b> of {res.teamCount} teams
        </p>
      )}
      <p className="mt-6 text-sm opacity-60">Next face coming up…</p>
    </Centered>
  );
}
