"use client";
// Read localStorage / sessionStorage without setState-in-effect: a tiny external store.
import { useSyncExternalStore } from "react";

type Kind = "local" | "session";
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

const store = (kind: Kind) => (kind === "local" ? window.localStorage : window.sessionStorage);

/** The stored value: a string, null when missing, or undefined while rendering on the server. */
export function useStoredValue(kind: Kind, key: string | null): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (key ? store(kind).getItem(key) : null),
    () => undefined,
  );
}

/** Write (or remove, with null) a value and update every component reading it. */
export function writeStored(kind: Kind, key: string, value: string | null) {
  if (value === null) store(kind).removeItem(key);
  else store(kind).setItem(key, value);
  listeners.forEach((l) => l());
}

const noop = () => () => {};

/** The page's origin (e.g. https://your-app.vercel.app); "" on the server. */
export function useOrigin(): string {
  return useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
}
