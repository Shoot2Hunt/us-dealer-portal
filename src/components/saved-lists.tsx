"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import type { SavedKey, SavedList, SavedState } from "@/lib/saved-items";
import { createSavedList, toggleSaved } from "@/lib/saved-actions";
import { HeartIcon } from "./heart-icon";

const keyOf = (k: SavedKey) => `${k.store}:${k.productId}:${k.variationId}`;

type Ctx = {
  lists: SavedList[];
  listsOf: (k: SavedKey) => number[];
  toggle: (k: SavedKey, listId: number, on: boolean) => Promise<void>;
  create: (name: string, k: SavedKey) => Promise<string | null>;
};
const SavedCtx = createContext<Ctx | null>(null);

/** The dealer's lists and what's in them, for every heart on the page. Changes show at once and are saved in the background. */
export function SavedListsProvider({ initial, children }: { initial: SavedState; children: React.ReactNode }) {
  const [lists, setLists] = useState(initial.lists);
  const [saved, setSaved] = useState(initial.saved);

  const set = (k: SavedKey, listId: number, on: boolean) =>
    setSaved((cur) => {
      const key = keyOf(k);
      const now = new Set(cur[key] ?? []);
      if (on) now.add(listId);
      else now.delete(listId);
      return { ...cur, [key]: [...now] };
    });

  const value: Ctx = {
    lists,
    listsOf: (k) => saved[keyOf(k)] ?? [],
    toggle: async (k, listId, on) => {
      set(k, listId, on); // optimistic
      try {
        set(k, listId, await toggleSaved(k, listId, on));
      } catch {
        set(k, listId, !on);
      }
    },
    create: async (name, k) => {
      try {
        const r = await createSavedList(name, k);
        if ("error" in r) return r.error;
        setLists((cur) => [...cur, r]);
        set(k, r.id, true);
        return null;
      } catch {
        return "Couldn't create the wishlist. Try again.";
      }
    },
  };
  return <SavedCtx.Provider value={value}>{children}</SavedCtx.Provider>;
}

/**
 * The heart: filled when the item is in any list. Opens a menu to tick the lists it's in, or make
 * a new list with it. The menu floats over the page (fixed), so table scroll areas don't clip it.
 */
export function SaveButton({ item: whole, className = "" }: { item: SavedKey; className?: string }) {
  const ctx = useContext(SavedCtx);
  // Only the ids go to the server, not the whole product the caller passed.
  const item: SavedKey = { store: whole.store, productId: whole.productId, variationId: whole.variationId };
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Below the heart, kept on screen; above it when there's no room below.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const b = button.current.getBoundingClientRect();
    const w = 256;
    const h = menu.current?.offsetHeight ?? 240;
    const below = b.bottom + 6 + h < window.innerHeight;
    setPos({ top: below ? b.bottom + 6 : Math.max(8, b.top - 6 - h), left: Math.min(Math.max(8, b.right - w), window.innerWidth - w - 8) });
  }, [open, naming, ctx?.lists.length]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    // The page moving would leave the menu behind, but scrolling the menu's own list is fine.
    const onScroll = (e: Event) => {
      if (!menu.current?.contains(e.target as Node)) close();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        button.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  if (!ctx) return null;
  const inLists = ctx.listsOf(item);
  const saved = inLists.length > 0;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!ctx) return;
    setBusy(true);
    setError(null);
    const err = await ctx.create(name, item);
    setBusy(false);
    if (err) return setError(err);
    setName("");
    setNaming(false);
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          setNaming(false);
          setError(null);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={saved ? `In ${inLists.length} wishlist${inLists.length === 1 ? "" : "s"}` : "Add to wishlist"}
        className={`inline-flex shrink-0 items-center justify-center rounded-full border transition active:scale-90 ${
          saved ? "border-red-200 bg-red-50 text-red-600" : "border-line bg-surface text-muted hover:border-red-200 hover:text-red-600"
        } ${className || "h-9 w-9"}`}
      >
        {/* A fixed size, centered in the circle (a % size has nothing to measure against here). */}
        <span key={String(saved)} className={`flex items-center justify-center ${saved ? "animate-pop-in" : ""}`}>
          <HeartIcon filled={saved} className="h-[18px] w-[18px]" />
        </span>
        <span className="sr-only">{saved ? "In your wishlist. Change wishlists" : "Add to wishlist"}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menu}
            role="dialog"
            aria-label="Add to wishlist"
            style={{ position: "fixed", top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: 256 }}
            className="z-50 animate-pop-in overflow-hidden rounded-lg border border-line bg-surface text-sm text-fg shadow-xl"
          >
            <p className="border-b border-line px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted">Add to wishlist</p>
            <ul className="max-h-60 overflow-y-auto py-1">
              {ctx.lists.map((l) => {
                const on = inLists.includes(l.id);
                return (
                  <li key={l.id}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 hover:bg-panel">
                      <input type="checkbox" checked={on} onChange={() => void ctx.toggle(item, l.id, !on)} className="h-4 w-4 accent-red-600" />
                      <span className="min-w-0 flex-1 truncate">{l.name}</span>
                      {l.id === 0 && <HeartIcon filled className="h-3.5 w-3.5 text-red-600" />}
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line p-2">
              {naming ? (
                <form onSubmit={create} className="space-y-2">
                  <input
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={60}
                    placeholder="Wishlist name, e.g. Spring restock"
                    aria-label="New wishlist name"
                    className="input py-1.5 text-sm"
                  />
                  {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
                  <div className="flex gap-2">
                    <button className="btn-accent flex-1 py-1.5 text-sm" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create & save"}</button>
                    <button type="button" className="btn-ghost py-1.5 text-sm" onClick={() => setNaming(false)}>Cancel</button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <button type="button" onClick={() => setNaming(true)} className="inline-flex items-center gap-1.5 rounded px-1 py-1 font-medium text-accent hover:underline">
                    <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" /> New wishlist
                  </button>
                  <Link href="/account?tab=saved" className="text-xs text-muted hover:text-fg hover:underline">See your wishlists</Link>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
