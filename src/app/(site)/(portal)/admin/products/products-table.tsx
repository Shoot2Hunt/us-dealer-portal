"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { usd } from "@/lib/money";
import { categoryLabel } from "../../inventory/filters";
import { useConfirm } from "@/components/confirm-dialog";
import { setListingAction } from "./actions";

/** Mirrors ListingRow in src/lib/product-listings.ts (that file is server-only). */
export type ProductRow = {
  store: string;
  brandName: string;
  productId: number;
  name: string;
  imageUrl: string | null;
  permalink: string | null;
  skus: string[];
  /** WooCommerce category slugs. */
  categories: string[];
  variants: number;
  minPrice: number | null;
  maxPrice: number | null;
  inStock: boolean;
  onBackorder: boolean;
  quantity: number | null;
  /** "unreviewed": undecided and already in the catalog before picking started; no badge. */
  status: "new" | "listed" | "hidden" | "unreviewed";
};

const STATUS: Record<Exclude<ProductRow["status"], "unreviewed">, { label: string; className: string; icon: string }> = {
  new: { label: "New", className: "bg-blue-50 text-blue-800", icon: "icon-[lucide--sparkles]" },
  listed: { label: "Shown to dealers", className: "bg-green-50 text-green-800", icon: "icon-[lucide--eye]" },
  hidden: { label: "Not for dealers", className: "bg-panel text-muted", icon: "icon-[lucide--eye-off]" },
};

const keyOf = (r: ProductRow) => `${r.store}:${r.productId}`;

export function ProductsTable({ rows, total, filters }: { rows: ProductRow[]; total: number; filters: Record<string, string> }) {
  // The selection belongs to the rows on screen: new rows (filters, paging or a saved
  // change) start a fresh one. `all` = "Select all N matching", not just this page.
  const rowsKey = rows.map(keyOf).join(",");
  const [sel, setSel] = useState<{ rows: string; items: Set<string>; all: boolean }>({ rows: rowsKey, items: new Set(), all: false });
  const current = sel.rows === rowsKey;
  const selected = current ? sel.items : new Set<string>();
  const allMatching = current && sel.all;
  const setSelected = (items: Set<string>) => setSel({ rows: rowsKey, items, all: false });
  const setAllMatching = () => setSel({ rows: rowsKey, items: new Set(rows.map(keyOf)), all: true });

  const [state, dispatch, pending] = useActionState(setListingAction, null);
  const allOn = rows.length > 0 && rows.every((r) => selected.has(keyOf(r)));
  const count = allMatching ? total : selected.size;
  const [confirm, confirmDialog] = useConfirm();

  const toggle = (k: string) => {
    const next = new Set(selected);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setSelected(next);
  };

  async function apply(listed: boolean) {
    if (!count) return;
    if (
      allMatching &&
      !(await confirm({
        title: `${listed ? "Show" : "Hide"} all ${total.toLocaleString()} matching products ${listed ? "to" : "from"} dealers?`,
        body: "This changes every product that matches your filters, not just this page.",
        confirmLabel: listed ? "Show to dealers" : "Hide from dealers",
        icon: listed ? "icon-[lucide--eye]" : "icon-[lucide--eye-off]",
      }))
    ) return;
    const fd = new FormData();
    fd.set("listed", listed ? "1" : "0");
    if (allMatching) {
      fd.set("allMatching", "1");
      for (const [k, v] of Object.entries(filters)) fd.set(k, v);
    } else for (const k of selected) fd.append("items", k);
    startTransition(() => dispatch(fd));
  }

  return (
    <div className="space-y-3">
      {confirmDialog}
      {state && (
        <p key={state.at} role="status" className={`animate-fade-up flex items-start gap-2 rounded-lg border p-3 text-sm ${state.error ? "border-amber-300 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-900"}`}>
          <span className={`${state.error ? "icon-[lucide--triangle-alert]" : "icon-[lucide--check]"} mt-0.5 h-4 w-4 shrink-0`} aria-hidden="true" /> {state.message}
        </p>
      )}

      <div className={`sticky top-10 z-10 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm shadow-sm transition-colors ${count ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
        <span className="font-medium">{count ? `${count.toLocaleString()} selected` : "Tick products to choose what dealers see"}</span>
        <button type="button" className="btn-accent" disabled={!count || pending} onClick={() => apply(true)}>
          <span className="icon-[lucide--eye] h-4 w-4" aria-hidden="true" /> Show to dealers
        </button>
        <button type="button" className="btn-ghost" disabled={!count || pending} onClick={() => apply(false)}>
          <span className="icon-[lucide--eye-off] h-4 w-4" aria-hidden="true" /> Not for dealers
        </button>
        {pending && <span className="text-muted">Saving…</span>}
        {allOn && !allMatching && total > rows.length && (
          <button type="button" className="text-accent hover:underline" onClick={setAllMatching}>
            Select all {total.toLocaleString()} matching
          </button>
        )}
        {count > 0 && (
          <button type="button" className="ml-auto text-accent hover:underline" onClick={() => setSelected(new Set())}>
            Clear selection
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="bg-panel text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allOn}
                  onChange={() => setSelected(allOn ? new Set() : new Set(rows.map(keyOf)))}
                />
              </th>
              <th className="px-3 py-2">Product</th>
              <th className="px-3 py-2">Brand</th>
              <th className="px-3 py-2 text-right">Retail</th>
              <th className="px-3 py-2">Stock</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Links</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7}className="px-3 py-10 text-center text-muted">No products match.</td>
              </tr>
            )}
            {rows.map((r) => {
              const k = keyOf(r);
              const on = allMatching || selected.has(k);
              const price =
                r.minPrice === null ? "—" : r.maxPrice !== null && r.maxPrice !== r.minPrice ? `${usd(r.minPrice)} – ${usd(r.maxPrice)}` : usd(r.minPrice);
              return (
                <tr key={k} className={`border-t border-line ${on ? "bg-accent-soft/60" : ""}`}>
                  <td className="px-3 py-2">
                    <input type="checkbox" aria-label={`Select ${r.name}`} checked={on} onChange={() => toggle(k)} />
                  </td>
                  <td className="px-3 py-2">
                    <label className="flex cursor-pointer items-center gap-3" onClick={(e) => { e.preventDefault(); toggle(k); }}>
                      {r.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={r.imageUrl} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded border border-line bg-surface object-contain" />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-line bg-panel text-muted">
                          <span className="icon-[lucide--image-off] h-4 w-4" aria-hidden="true" />
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block font-medium">{r.name}</span>
                        <span className="block text-xs text-muted">
                          {r.skus.length ? `SKU ${r.skus.slice(0, 3).join(", ")}${r.skus.length > 3 ? ` +${r.skus.length - 3}` : ""}` : "No SKU"}
                          {r.variants > 0 && ` · ${r.variants} variation${r.variants === 1 ? "" : "s"}`}
                        </span>
                        {r.categories.length > 0 && (
                          <span className="mt-1 flex flex-wrap gap-1">
                            {r.categories.map((c) => (
                              <span key={c} className="rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] text-muted">{categoryLabel(c)}</span>
                            ))}
                          </span>
                        )}
                      </span>
                    </label>
                  </td>
                  <td className="px-3 py-2 text-muted">{r.brandName}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{price}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.inStock ? (
                      <span className="text-green-700">In stock{r.quantity !== null && <span className="text-muted"> · {r.quantity}</span>}{r.onBackorder && <span className="block text-xs text-amber-700">Some on backorder</span>}</span>
                    ) : r.onBackorder ? (
                      <span className="text-amber-700">On backorder</span>
                    ) : (
                      <span className="text-red-700">Out of stock</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.status !== "unreviewed" && (
                      <span className={`badge inline-flex items-center gap-1 ${STATUS[r.status].className}`}>
                        <span className={`${STATUS[r.status].icon} h-3 w-3`} aria-hidden="true" /> {STATUS[r.status].label}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <span className="flex gap-3">
                      {r.status === "listed" && (
                        <Link href={`/inventory/${r.store}/${r.productId}`} className="text-accent hover:underline">Details</Link>
                      )}
                      {r.permalink && (
                        <a href={r.permalink} target="_blank" rel="noreferrer" className="text-accent hover:underline">Store ↗</a>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
