"use client";

import { useSyncExternalStore } from "react";

/**
 * Hands the one-time recovery codes from the 2FA setup screen to the account page. They live in
 * this browser tab only (sessionStorage, gone when the tab closes) and are never stored server-side:
 * the database keeps hashes only.
 */
const KEY = "dp-recovery-codes";
const EVENT = "dp-recovery-codes-changed";

export function handOffRecoveryCodes(codes: string[]) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(codes));
  } catch {
    // Storage blocked: they can still make a new set from the account page.
  }
}

export function clearHandedOffCodes() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

function read(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}

/** The handed-off codes, or null. Null on the server, so hydration matches. */
export function useHandedOffCodes(): string[] | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  if (!raw) return null;
  try {
    const codes: unknown = JSON.parse(raw);
    return Array.isArray(codes) && codes.every((c) => typeof c === "string") ? codes : null;
  } catch {
    return null;
  }
}
