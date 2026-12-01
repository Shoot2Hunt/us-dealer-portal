"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { logout } from "@/app/(site)/(auth)/actions";

/** When the server last recorded activity (ms), shared by every open tab. */
const SEEN_KEY = "dp:sessionSeen";
/** Tell the server about clicks/typing at most this often. */
const PING_EVERY_MS = 60_000;
/** Show the "still there?" warning this long before signing out. */
const WARN_MS = 2 * 60_000;

const readSeen = () => Number(localStorage.getItem(SEEN_KEY)) || 0;

/**
 * Signs the person out after `idleMinutes` with no activity, matching the server's check in
 * src/proxy.ts. Warns two minutes ahead with a countdown; any click, key press or scroll (in
 * any tab) keeps them signed in. The server is what enforces it: this just makes it visible.
 */
export function IdleTimer({ idleMinutes }: { idleMinutes: number }) {
  const idleMs = idleMinutes * 60_000;
  const pathname = usePathname();
  const lastPing = useRef(0);
  const [left, setLeft] = useState<number | null>(null);

  const expire = useCallback(() => {
    // The proxy sees the idle session, clears it and sends them to /login with the reason.
    // (If another tab kept the session alive, this just reloads the page, still signed in.)
    window.location.reload();
  }, []);

  const ping = useCallback(async () => {
    lastPing.current = Date.now();
    try {
      const res = await fetch("/api/session/ping", { method: "POST", cache: "no-store" });
      if (res.status === 401) return expire();
      if (res.ok) localStorage.setItem(SEEN_KEY, String(Date.now()));
    } catch {
      lastPing.current = 0; // offline: try again on the next bit of activity
    }
  }, [expire]);

  const activity = useCallback(() => {
    if (Date.now() - lastPing.current > PING_EVERY_MS) void ping();
  }, [ping]);

  // Each page they open counts as activity.
  useEffect(() => {
    lastPing.current = 0;
    activity();
  }, [pathname, activity]);

  useEffect(() => {
    const events = ["pointerdown", "pointermove", "keydown", "scroll", "touchstart", "wheel"] as const;
    for (const e of events) window.addEventListener(e, activity, { passive: true });

    const tick = () => {
      const seen = readSeen();
      if (!seen) return;
      const remaining = seen + idleMs - Date.now();
      if (remaining <= 0) return expire();
      setLeft(remaining <= WARN_MS ? remaining : null);
    };
    const timer = setInterval(tick, 1000);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      for (const e of events) window.removeEventListener(e, activity);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activity, expire, idleMs]);

  if (left === null) return null;
  const secs = Math.ceil(left / 1000);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-ink/40 px-4" role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-desc">
      <div className="card w-full max-w-sm space-y-4 shadow-xl">
        <div className="flex items-start gap-3">
          <span className="icon-[lucide--timer] mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
          <div>
            <h2 id="idle-title" className="font-semibold">Are you still there?</h2>
            <p id="idle-desc" className="mt-1 text-sm text-muted">
              For your security you&apos;ll be signed out in{" "}
              <strong className="tabular-nums text-ink" aria-live="polite">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</strong>{" "}
              after {idleMinutes} minutes of inactivity.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <form action={logout}>
            <button className="btn-ghost">Sign out</button>
          </form>
          <button type="button" className="btn" autoFocus onClick={() => void ping().then(() => setLeft(null))}>
            Stay signed in
          </button>
        </div>
      </div>
    </div>
  );
}
