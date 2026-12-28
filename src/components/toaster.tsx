"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * Pop-up messages in the corner of the screen, shown from anywhere in client code with
 * showToast(). <Toaster /> is mounted once in the portal chrome. Success messages close
 * themselves after a few seconds; errors stay until closed.
 */

type ToastItem = { id: number; message: string; ok: boolean; icon?: string; href?: string };
const EVENT = "portal:toast";
let nextId = 1;

export function showToast(message: string, opts: { ok?: boolean; icon?: string; /** Adds a "View" link, and stays longer. */ href?: string } = {}) {
  window.dispatchEvent(new CustomEvent<ToastItem>(EVENT, { detail: { id: nextId++, message, ok: opts.ok ?? true, icon: opts.icon, href: opts.href } }));
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const close = (id: number) => setItems((cur) => cur.filter((t) => t.id !== id));

  useEffect(() => {
    const onToast = (e: Event) => {
      const t = (e as CustomEvent<ToastItem>).detail;
      setItems((cur) => [...cur.slice(-2), t]); // at most 3 at once
      if (t.ok) setTimeout(() => close(t.id), t.href ? 15_000 : 4500);
    };
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[110] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          role={t.ok ? "status" : "alert"}
          className={`pointer-events-auto flex animate-fade-up items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm shadow-lg ${
            t.ok ? "border-line bg-surface text-fg" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span
            className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${t.icon ?? (t.ok ? "icon-[lucide--circle-check]" : "icon-[lucide--circle-alert]")} ${t.ok ? "text-accent" : ""}`}
            aria-hidden="true"
          />
          <p className="min-w-0 flex-1 break-words">
            {t.message}
            {t.href && <Link href={t.href} onClick={() => close(t.id)} className="ml-2 font-medium text-accent hover:underline">View</Link>}
          </p>
          <button type="button" onClick={() => close(t.id)} className="opacity-60 hover:opacity-100" aria-label="Close">
            <span className="icon-[lucide--x] h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
