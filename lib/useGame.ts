"use client";
// Keeps a screen in sync with the server: polling + Supabase Realtime + timed refreshes,
// and a clock corrected to server time (phones drift).
import { useCallback, useEffect, useRef, useState } from "react";
import { browserDb } from "./supabase-browser";

type Syncable = {
  serverNow: number;
  session: { id: string } | null;
  round?: { id: string; startedAt: number; endsAt: number; hintAt?: number[] } | null;
};

const GRACE_MS = 2000;

export function useGame<T extends Syncable>(url: string | null, opts: { pollMs: number; jitterMs?: number }) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const offset = useRef(0);
  const bestRtt = useRef(Infinity);
  const inFlight = useRef(false);
  const urlRef = useRef(url);
  // Declared before the polling effect, so the new URL is in place before it refreshes.
  useEffect(() => {
    urlRef.current = url;
  }, [url]);

  const refresh = useCallback(async () => {
    const u = urlRef.current;
    if (!u || inFlight.current) return;
    inFlight.current = true;
    try {
      const t0 = Date.now();
      const res = await fetch(u, { cache: "no-store" });
      const t1 = Date.now();
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
      const rtt = t1 - t0;
      // Keep the clock offset from the fastest round trip seen (most accurate), refreshed now and then.
      if (rtt <= bestRtt.current * 1.5 || bestRtt.current === Infinity) {
        bestRtt.current = Math.min(bestRtt.current, rtt);
        offset.current = json.serverNow - (t0 + t1) / 2;
      }
      setData(json as T);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection problem");
    } finally {
      inFlight.current = false;
    }
  }, []);

  const now = useCallback(() => Date.now() + offset.current, []);

  // Polling (fallback) + refresh when the tab becomes visible again.
  useEffect(() => {
    if (!url) return;
    refresh();
    const id = setInterval(refresh, opts.pollMs);
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [url, opts.pollMs, refresh]);

  // Realtime: the host's button presses update the sessions row → refresh instantly.
  const sessionId = data?.session?.id;
  useEffect(() => {
    const sb = browserDb();
    if (!sb || !sessionId) return;
    const channel = sb
      .channel(`session-${sessionId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sessions", filter: `id=eq.${sessionId}` },
        () => setTimeout(refresh, Math.random() * (opts.jitterMs ?? 0)),
      )
      .subscribe();
    return () => {
      sb.removeChannel(channel);
    };
  }, [sessionId, refresh, opts.jitterMs]);

  // Timed refreshes: round start, each hint wave, time up, results.
  const roundId = data?.round?.id;
  const startedAt = data?.round?.startedAt;
  const endsAt = data?.round?.endsAt;
  const hintKey = (data?.round?.hintAt ?? []).join(",");
  useEffect(() => {
    if (!roundId || !startedAt || !endsAt) return;
    const hintAt = hintKey ? hintKey.split(",").map(Number) : [];
    const moments = [startedAt, ...hintAt, endsAt + GRACE_MS + 300];
    const timers = moments
      .map((m) => m - now() + 60 + Math.random() * (opts.jitterMs ?? 0))
      .filter((delay) => delay > 0)
      .map((delay) => setTimeout(refresh, delay));
    return () => timers.forEach(clearTimeout);
  }, [roundId, startedAt, endsAt, hintKey, now, refresh, opts.jitterMs]);

  return { data, error, refresh, now };
}

/** Re-render every `ms` milliseconds (for countdowns). */
export function useTicker(ms = 200) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
