"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { flyToCart, useCart } from "@/components/cart";
import { moveSavedItem, saveItemNote, toggleSaved } from "@/lib/saved-actions";
import type { SavedList, SavedRow } from "@/lib/saved-items";
import { usd } from "@/lib/money";
import { showToast } from "@/components/toaster";

type Row = Omit<SavedRow, "savedAt"> & { savedAt: string };
type Show = "all" | "instock" | "dropped";
type Sort = "recent" | "oldest" | "low" | "high" | "name";

const SHOW: [Show, string][] = [["all", "All items"], ["instock", "In stock"], ["dropped", "Price dropped"]];
const SORT: [Sort, string][] = [["recent", "Most recently added"], ["oldest", "Oldest first"], ["low", "Price: low to high"], ["high", "Price: high to low"], ["name", "Name: A to Z"]];

const keyOf = (r: Row) => `${r.store}:${r.productId}:${r.variationId}`;
const hrefOf = (r: Row) => `/inventory/${r.store}/${r.productId}${r.variationId ? `?v=${r.variationId}` : ""}`;
const pill = "inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-sm transition-colors hover:bg-panel disabled:opacity-60";

/** How the price moved since the item was saved: percent and the price then. Null when unchanged or unknown. */
function priceChange(r: Row) {
  const now = r.item?.dealerPrice;
  if (now == null || r.savedPrice == null || r.savedPrice <= 0 || Math.abs(now - r.savedPrice) < 0.005) return null;
  return { pct: Math.round(((r.savedPrice - now) / r.savedPrice) * 100), was: r.savedPrice, dropped: now < r.savedPrice };
}

/** The open list: search, show, sort and list/grid view on top, then the items. Filtering is all in the browser. */
export function SavedListView({ listId, lists, rows }: { listId: number; lists: SavedList[]; rows: Row[] }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const [view, setView] = useState<"list" | "grid">("list");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const price = (r: Row) => r.item?.dealerPrice ?? Infinity;
    return rows
      .filter((r) => !needle || [r.item?.name, r.item?.sku, r.item?.brandName, r.note].some((x) => x?.toLowerCase().includes(needle)))
      .filter((r) => show === "all" || (show === "instock" ? r.item?.inStock && !r.item.restriction : priceChange(r)?.dropped))
      .sort((a, b) =>
        sort === "oldest" ? a.savedAt.localeCompare(b.savedAt)
        : sort === "low" ? price(a) - price(b)
        : sort === "high" ? (b.item?.dealerPrice ?? -1) - (a.item?.dealerPrice ?? -1)
        : sort === "name" ? (a.item?.name ?? "~").localeCompare(b.item?.name ?? "~")
        : b.savedAt.localeCompare(a.savedAt),
      );
  }, [rows, q, show, sort]);

  if (!rows.length) {
    return (
      <div className="rounded-lg border border-line px-6 py-14 text-center">
        <p className="font-medium">This wishlist is empty.</p>
        <p className="mt-1 text-sm text-muted">Tap the heart on any product in Inventory to save it here.</p>
        <Link href="/inventory" className="btn mt-4">Browse inventory</Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 border-b border-line pb-3">
        <div className="flex gap-1" role="group" aria-label="View">
          {(["grid", "list"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              title={v === "grid" ? "Grid" : "List"}
              className="border-b-2 border-transparent px-1.5 pb-1 text-muted hover:text-fg aria-pressed:border-accent aria-pressed:text-fg"
            >
              <span className={`${v === "grid" ? "icon-[lucide--layout-grid]" : "icon-[lucide--list]"} h-4.5 w-4.5`} aria-hidden="true" />
              <span className="sr-only">{v === "grid" ? "Grid view" : "List view"}</span>
            </button>
          ))}
        </div>
        <AddAllButton rows={shown} />
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          <label className="relative">
            <span className="icon-[lucide--search] pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this wishlist" aria-label="Search this wishlist" className="input w-52 py-1.5 pl-9" />
          </label>
          <label className="flex items-center gap-1.5 rounded-md border border-line px-2.5">
            <span className="text-muted">Show:</span>
            <select value={show} onChange={(e) => setShow(e.target.value as Show)} className="bg-transparent py-1.5 outline-none">
              {SHOW.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 rounded-md border border-line px-2.5">
            <span className="text-muted">Sort by:</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-transparent py-1.5 outline-none">
              {SORT.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        </div>
      </div>

      {!shown.length && <p className="py-8 text-center text-sm text-muted">Nothing in this wishlist matches.</p>}

      {view === "list" ? (
        <ul className="space-y-4">
          {shown.map((r) => <ItemRow key={keyOf(r)} row={r} listId={listId} lists={lists} />)}
        </ul>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((r) => <ItemCard key={keyOf(r)} row={r} listId={listId} />)}
        </ul>
      )}
    </div>
  );
}

const canOrder = (r: Row) => Boolean(r.item && r.item.inStock && !r.item.restriction && r.item.dealerPrice !== null);

/**
 * Adds every orderable item shown (after search and Show filters) at its minimum quantity.
 * Out-of-stock, restricted and discontinued items are skipped, and the toast says how many.
 */
function AddAllButton({ rows }: { rows: Row[] }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  const orderable = rows.filter(canOrder);
  const skipped = rows.length - orderable.length;
  const total = orderable.reduce((sum, r) => sum + r.item!.dealerPrice! * r.item!.minQuantity, 0);
  if (!rows.length) return null;
  return (
    <button
      type="button"
      disabled={!orderable.length}
      title={orderable.length ? `${orderable.length} item${orderable.length === 1 ? "" : "s"} · ${usd(total)}` : "Nothing here can be ordered right now"}
      onClick={(e) => {
        for (const r of orderable) {
          const it = r.item!;
          cart.add({ id: it.id, name: it.name, sku: it.sku, brandName: it.brandName, store: it.store, unitPrice: it.dealerPrice!, minQuantity: it.minQuantity, imageUrl: it.imageUrl }, it.minQuantity);
        }
        setAdded(true);
        setTimeout(() => setAdded(false), 1800);
        void flyToCart(e.currentTarget).then(cart.bump);
        showToast(
          `Added ${orderable.length} item${orderable.length === 1 ? "" : "s"} to your cart (${usd(total)}).` +
            (skipped ? ` ${skipped} couldn't be added: out of stock or not available to order.` : ""),
          { icon: "icon-[lucide--shopping-cart]" },
        );
      }}
      className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold text-white shadow-sm transition active:scale-95 disabled:cursor-not-allowed disabled:bg-muted/40 disabled:shadow-none ${added ? "bg-green-600" : "bg-accent hover:bg-accent-dark"}`}
    >
      {added ? (
        <><span className="icon-[lucide--check] h-4 w-4" aria-hidden="true" /> Added</>
      ) : (
        <><span className="icon-[lucide--shopping-cart] h-4 w-4" aria-hidden="true" /> Add all to cart{orderable.length > 0 && <span className="font-normal opacity-80"> ({orderable.length})</span>}</>
      )}
    </button>
  );
}

/** "$80.00", with the dollar sign raised like a shelf tag. */
function Price({ value, big = false }: { value: number; big?: boolean }) {
  const [whole, cents] = value.toFixed(2).split(".");
  return (
    <span className={`font-medium ${big ? "text-2xl" : "text-lg"}`}>
      <sup className="text-[0.55em]">$</sup>
      {Number(whole).toLocaleString()}
      <sup className="text-[0.55em]">{cents}</sup>
    </span>
  );
}

function Thumb({ row, className }: { row: Row; className: string }) {
  return (
    <Link href={hrefOf(row)} className={`flex items-center justify-center overflow-hidden bg-panel ${className}`}>
      {row.item?.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={row.item.imageUrl} alt="" className="h-full w-full object-contain p-2" loading="lazy" />
      ) : (
        <span className="icon-[lucide--package] h-10 w-10 text-muted" aria-hidden="true" />
      )}
    </Link>
  );
}

function useItemActions(row: Row, listId: number) {
  const cart = useCart();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState(false);
  const it = row.item;
  // Only the ids go to the server.
  const key = { store: row.store, productId: row.productId, variationId: row.variationId };
  const orderable = Boolean(it && it.inStock && !it.restriction && it.dealerPrice !== null);
  return {
    pending,
    added,
    orderable,
    addToCart: (e: React.MouseEvent<HTMLButtonElement>) => {
      if (!it || !orderable) return;
      cart.add({ id: it.id, name: it.name, sku: it.sku, brandName: it.brandName, store: it.store, unitPrice: it.dealerPrice!, minQuantity: it.minQuantity, imageUrl: it.imageUrl }, it.minQuantity);
      setAdded(true);
      setTimeout(() => setAdded(false), 1500);
      void flyToCart(e.currentTarget).then(cart.bump);
    },
    remove: () =>
      startTransition(async () => {
        await toggleSaved(key, listId, false);
        router.refresh();
      }),
    move: (to: number) => startTransition(() => moveSavedItem(key, listId, to)),
    saveNote: (note: string) => startTransition(() => saveItemNote(key, listId, note)),
  };
}

function CartButton({ a, minQuantity }: { a: ReturnType<typeof useItemActions>; minQuantity: number }) {
  if (!a.orderable) return null;
  return (
    <button type="button" onClick={a.addToCart} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-accent-dark active:scale-95">
      {a.added ? <><span className="icon-[lucide--check] h-4 w-4" aria-hidden="true" /> Added</> : minQuantity > 1 ? `Add ${minQuantity} to Cart` : "Add to Cart"}
    </button>
  );
}

function ItemRow({ row, listId, lists }: { row: Row; listId: number; lists: SavedList[] }) {
  const a = useItemActions(row, listId);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState(row.note ?? "");
  const it = row.item;
  const change = priceChange(row);
  const others = lists.filter((l) => l.id !== listId);

  return (
    <li className={`flex overflow-hidden rounded-lg border border-line bg-surface transition-opacity ${a.pending ? "opacity-60" : ""}`}>
      <Thumb row={row} className="w-32 shrink-0 sm:w-44" />
      <div className="min-w-0 flex-1 space-y-1 p-4 text-sm">
        {it ? (
          <>
            <Link href={hrefOf(row)} className="line-clamp-2 text-base font-semibold text-accent hover:underline">{it.name}</Link>
            <p>by {it.brandName}{it.sku && <span className="text-muted"> · SKU {it.sku}</span>}</p>
            <div className="pt-1">
              {it.dealerPrice !== null ? <Price value={it.dealerPrice} big /> : <span className="text-muted">No dealer price yet</span>}
              {it.compareAtPrice !== null && it.dealerPrice !== null && it.compareAtPrice > it.dealerPrice && (
                <span className="ml-2 text-xs text-muted">List price: <span className="line-through">{usd(it.compareAtPrice)}</span></span>
              )}
            </div>
            {change && (
              <p className="text-xs">
                <strong className={change.dropped ? "text-green-700 dark:text-green-400" : ""}>Price {change.dropped ? "dropped" : "went up"} {Math.abs(change.pct) || "<1"}%</strong>{" "}
                <span className="text-muted">(was {usd(change.was)} when added to list)</span>
              </p>
            )}
            <p className={it.restriction ? "text-red-700 dark:text-red-400" : it.inStock ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400"}>
              {it.restriction ?? (it.inStock ? (it.stockStatus === "onbackorder" ? "On backorder" : it.stockQuantity !== null ? `${it.stockQuantity} in stock` : "In stock") : "Out of stock")}
            </p>
          </>
        ) : (
          <p className="text-muted">This product is no longer available.</p>
        )}

        {noting ? (
          <form
            className="space-y-2 pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              a.saveNote(note);
              setNoting(false);
            }}
          >
            <textarea autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="e.g. For the Smith order, ask about 10+ pricing" className="input text-sm" aria-label="Note" />
            <div className="flex gap-2">
              <button className="btn-accent py-1 text-sm">Save note</button>
              <button type="button" className="btn-ghost py-1 text-sm" onClick={() => { setNoting(false); setNote(row.note ?? ""); }}>Cancel</button>
            </div>
          </form>
        ) : (
          row.note && <p className="mt-2 whitespace-pre-line rounded bg-panel px-3 py-2 text-sm"><span className="font-medium">Note: </span>{row.note}</p>
        )}

        <p className="pt-3 text-xs text-muted">Item added {new Date(row.savedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}</p>

        <div className="flex flex-wrap items-center gap-2 pt-2">
          {it && <CartButton a={a} minQuantity={it.minQuantity} />}
          {!noting && (
            <button type="button" className={pill} onClick={() => setNoting(true)}>{row.note ? "Edit note" : "Add a note"}</button>
          )}
          {others.length > 0 && (
            <label className={`${pill} relative cursor-pointer`}>
              Move
              <span className="icon-[lucide--chevron-down] h-3.5 w-3.5" aria-hidden="true" />
              {/* The native select sits invisibly over the pill: a real menu, keyboard and screen reader included. */}
              <select
                value=""
                disabled={a.pending}
                onChange={(e) => e.target.value && a.move(Number(e.target.value))}
                aria-label="Move to another wishlist"
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                <option value="" disabled>Move to…</option>
                {others.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={a.remove} disabled={a.pending} className={`${pill} px-2.5`} title="Remove from this wishlist">
            <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Remove from this wishlist</span>
          </button>
        </div>
      </div>
    </li>
  );
}

function ItemCard({ row, listId }: { row: Row; listId: number }) {
  const a = useItemActions(row, listId);
  const it = row.item;
  const change = priceChange(row);
  return (
    <li className={`flex flex-col overflow-hidden rounded-lg border border-line bg-surface ${a.pending ? "opacity-60" : ""}`}>
      <Thumb row={row} className="aspect-square w-full" />
      <div className="flex flex-1 flex-col gap-1 p-3 text-sm">
        {it ? (
          <>
            <Link href={hrefOf(row)} className="line-clamp-2 font-semibold text-accent hover:underline">{it.name}</Link>
            <p className="text-muted">by {it.brandName}</p>
            {it.dealerPrice !== null && <Price value={it.dealerPrice} />}
            {change?.dropped && <p className="text-xs font-semibold text-green-700 dark:text-green-400">Price dropped {change.pct || "<1"}%</p>}
          </>
        ) : (
          <p className="text-muted">No longer available.</p>
        )}
        <div className="mt-auto flex items-center gap-2 pt-2">
          {it && <CartButton a={a} minQuantity={it.minQuantity} />}
          <button type="button" onClick={a.remove} disabled={a.pending} className={`${pill} ml-auto px-2.5`} title="Remove from this wishlist">
            <span className="icon-[lucide--trash-2] h-4 w-4" aria-hidden="true" />
            <span className="sr-only">Remove from this wishlist</span>
          </button>
        </div>
      </div>
    </li>
  );
}
