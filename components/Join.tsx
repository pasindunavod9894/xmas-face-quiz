"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Snow } from "@/components/Visuals";
import { writeStored } from "@/lib/useStored";

export const tokenKey = (code: string) => `xfq-token-${code.toUpperCase()}`;

export default function Join({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already joined on this phone? Go straight back to the game.
  useEffect(() => {
    if (!initialCode) return;
    const token = localStorage.getItem(tokenKey(initialCode));
    if (!token) return;
    fetch(`/api/state?code=${encodeURIComponent(initialCode)}&token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((s) => {
        if (s.me && !s.me.kicked) router.replace(`/play?code=${encodeURIComponent(initialCode.toUpperCase())}`);
      })
      .catch(() => {});
  }, [initialCode, router]);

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
        body: JSON.stringify({ code, name: finalName, token: localStorage.getItem(tokenKey(code)) }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not join");
        if (json.suggestion) setSuggestion(json.suggestion);
        return;
      }
      writeStored("local", tokenKey(code), json.token);
      router.push(`/play?code=${encodeURIComponent(code)}`);
    } catch {
      setError("No connection. Check your Wi-Fi or mobile data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-6">
      <Snow count={25} />
      <form onSubmit={submit} className="card relative z-10 w-full max-w-sm space-y-5 p-6">
        <div className="text-center">
          <h1 className="font-display text-4xl font-extrabold gold-text">Guess the Eyes</h1>
          <p className="mt-1 opacity-80">Christmas party quiz</p>
        </div>
        {!initialCode && (
          <label className="block">
            <span className="mb-1 block text-sm opacity-80">Game code (on the big screen)</span>
            <input
              className="input text-center font-mono text-2xl uppercase tracking-[0.4em]"
              value={code}
              maxLength={4}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
              autoCapitalize="characters"
              autoComplete="off"
            />
          </label>
        )}
        <label className="block">
          <span className="mb-1 block text-sm opacity-80">Your name</span>
          <input
            className="input text-xl"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={16}
            placeholder="e.g. Pasindu"
            autoComplete="nickname"
            autoFocus
          />
        </label>
        {error && <p className="rounded-lg bg-crimson/20 p-3 text-sm">{error}</p>}
        {suggestion && (
          <button type="button" className="btn btn-ghost w-full" onClick={() => { setName(suggestion); submit(undefined, suggestion); }}>
            Join as “{suggestion}”
          </button>
        )}
        <button className="btn btn-gold w-full text-lg" disabled={busy || name.trim().length < 2 || code.length !== 4}>
          {busy ? "Joining…" : "Join the game"}
        </button>
      </form>
    </main>
  );
}
