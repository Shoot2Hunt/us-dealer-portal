"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { toggleStockAlert } from "@/app/(site)/(portal)/inventory/[store]/[id]/actions";

type WatchKey = { store: string; productId: number; variationId: number };
const keyOf = (k: WatchKey) => `${k.store}:${k.productId}:${k.variationId}`;

type Ctx = { watched: Set<string>; set: (k: WatchKey, on: boolean) => void };
const WatchCtx = createContext<Ctx | null>(null);

/** The out-of-stock items the dealer is watching, for every watch button on the page. */
export function WatchProvider({ initial, children }: { initial: string[]; children: React.ReactNode }) {
  const [watched, setWatched] = useState(() => new Set(initial));
  const set = (k: WatchKey, on: boolean) =>
    setWatched((cur) => {
      const next = new Set(cur);
      if (on) next.add(keyOf(k));
      else next.delete(keyOf(k));
      return next;
    });
  return <WatchCtx.Provider value={{ watched, set }}>{children}</WatchCtx.Provider>;
}

/**
 * Watch an out-of-stock item: one "back in stock" email when a sync sees it orderable again
 * (src/lib/stock-alerts.ts). The same alert as "Notify me" on the product page.
 */
export function WatchButton({ item: whole, className = "" }: { item: WatchKey; className?: string }) {
  const ctx = useContext(WatchCtx);
  const [pending, startTransition] = useTransition();
  if (!ctx) return null;
  // Only the ids go to the server, not the whole product the caller passed.
  const item: WatchKey = { store: whole.store, productId: whole.productId, variationId: whole.variationId };
  const on = ctx.watched.has(keyOf(item));
  const label = on ? "Watching: we'll email you when it's back in stock. Click to stop." : "Watch: email me when it's back in stock";

  const toggle = () =>
    startTransition(async () => {
      ctx.set(item, !on); // optimistic
      try {
        ctx.set(item, await toggleStockAlert(item, !on));
      } catch {
        ctx.set(item, on);
      }
    });

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={on}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center rounded-full border transition active:scale-90 disabled:opacity-70 ${
        on ? "border-accent/30 bg-accent/10 text-accent" : "border-line bg-surface text-muted hover:border-accent/30 hover:text-accent"
      } ${className || "h-9 w-9"}`}
    >
      <span key={String(on)} className={`flex items-center justify-center ${on ? "animate-pop-in" : ""}`}>
        <span className={`${on ? "icon-[lucide--bell-ring]" : "icon-[lucide--eye]"} h-[18px] w-[18px]`} aria-hidden="true" />
      </span>
      <span className="sr-only">{label}</span>
    </button>
  );
}
