"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "dismissed-header-bars";
const EVENT = "dismissed-header-bars-change";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
const read = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? "[]";
  } catch {
    return "[]";
  }
};
const parse = (raw: string): string[] => {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

/** Wraps an announcement bar with a close button; remembers in this browser that it was closed. */
export function DismissibleBar({ id, children }: { id: string; children: React.ReactNode }) {
  // Server render (and first paint) shows the bar; the browser hides it if it was closed before.
  const closed = parse(useSyncExternalStore(subscribe, read, () => "[]"));
  if (closed.includes(id)) return null;
  return (
    <div className="relative">
      {children}
      <button
        type="button"
        aria-label="Close announcement"
        onClick={() => {
          try {
            // Only the latest few, so old messages don't pile up.
            localStorage.setItem(STORAGE_KEY, JSON.stringify([...closed.filter((c) => c !== id), id].slice(-20)));
          } catch {}
          window.dispatchEvent(new Event(EVENT));
        }}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 opacity-70 transition hover:bg-black/10 hover:opacity-100"
      >
        <span className="icon-[lucide--x] block h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
