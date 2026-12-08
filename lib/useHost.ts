"use client";
// Host password (kept for this browser tab) and a fetch helper that sends it. Shared by /admin and /qr-generator.
import { useCallback } from "react";
import { useStoredValue, writeStored } from "./useStored";

const PW_KEY = "xfq-host-password";

export function setHostPassword(pw: string | null) {
  writeStored("session", PW_KEY, pw);
}

/** pw is undefined while rendering on the server, null when not logged in. */
export function useHost() {
  const pw = useStoredValue("session", PW_KEY);
  const api = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await fetch(path, {
        ...init,
        headers: { ...(init.headers ?? {}), "x-host-password": pw ?? "" },
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) setHostPassword(null);
      if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
      return json;
    },
    [pw],
  );
  return { pw, api };
}
