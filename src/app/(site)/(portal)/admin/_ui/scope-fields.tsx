"use client";

import { useMemo, useState } from "react";
import { FieldError } from "@/components/field-error";
import { BRANDS, MULTI_BRAND } from "@/lib/brands";
import { productsCovered, type PickItem } from "@/lib/promotion-edit";
import { categoryLabel } from "../../inventory/filters";

/** What a promotion or discount code covers. `limited`: only what's picked, instead of everything. */
export type Scope = { limited: boolean; brands: string[]; categories: string[]; skus: string[] };

/** "Everything" is saved as three empty lists. */
export const savedScope = (d: Scope) => (d.limited ? { brands: d.brands, categories: d.categories, skus: d.skus } : { brands: [], categories: [], skus: [] });
/** Limited to nothing. Saved like this it would mean the opposite: no limits, so everything. */
export const nothingPicked = (d: Scope) => d.limited && !d.brands.length && !d.categories.length && !d.skus.length;
export const NOTHING_PICKED = "Pick at least one category or product, or choose “Everything”.";

export function ScopeSection({ scope: d, set, items, error }: { scope: Scope; set: (patch: Partial<Scope>) => void; items: PickItem[]; error?: string }) {
  const empty = nothingPicked(d);
  const covered = empty ? 0 : productsCovered(items, savedScope(d));
  return (
    <>
      <div className="space-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="radio" name="limited" checked={!d.limited} onChange={() => set({ limited: false })} /> Everything</label>
        <label className="flex items-center gap-2"><input type="radio" name="limited" checked={d.limited} onChange={() => set({ limited: true })} /> Only certain categories or products</label>
      </div>
      {d.limited && <ScopeFields d={d} set={set} items={items} />}
      <FieldError id="scope-error">{error}</FieldError>
      {!empty && (
        <p role="status" className={`text-sm ${covered ? "text-muted" : "text-amber-700"}`}>
          {covered ? `Covers ${covered.toLocaleString()} product${covered === 1 ? "" : "s"} dealers can see right now.` : "This doesn't match any product dealers can see right now."}
          {d.limited && d.categories.length > 0 && d.skus.length > 0 && " With both filled in, only the products you picked that are also in those categories count."}
        </p>
      )}
    </>
  );
}

/** Categories as tick boxes, products by search. Saved entries no product matches any more stay listed, so they can be removed. */
function ScopeFields({ d, set, items }: { d: Scope; set: (patch: Partial<Scope>) => void; items: PickItem[] }) {
  const [q, setQ] = useState("");
  const categories = useMemo(() => [...new Set([...items.flatMap((i) => i.categories), ...d.categories])].sort((a, b) => a.localeCompare(b)), [items, d.categories]);
  const nameOf = useMemo(() => new Map(items.filter((i) => i.sku).map((i) => [i.sku!.trim().toLowerCase(), i.name])), [items]);
  /** Each product with the SKUs of all its options. */
  const products = useMemo(() => {
    const m = new Map<string, { key: string; name: string; skus: string[]; hay: string }>();
    for (const i of items) {
      if (!i.sku) continue;
      const key = `${i.store}:${i.productId}`;
      const p = m.get(key) ?? { key, name: i.name, skus: [], hay: "" };
      p.skus.push(i.sku.trim());
      p.hay += ` ${i.name} ${i.sku}`.toLowerCase();
      m.set(key, p);
    }
    return [...m.values()];
  }, [items]);
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const picked = new Set(d.skus.map((s) => s.trim().toLowerCase()));
  const matches = terms.length ? products.filter((p) => terms.every((t) => p.hay.includes(t)) && p.skus.some((s) => !picked.has(s.toLowerCase()))).slice(0, 8) : [];
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="space-y-5 border-t border-line pt-4 text-sm">
      {MULTI_BRAND && (
        <fieldset>
          <legend className="label">Brands</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {BRANDS.map((b) => (
              <label key={b.key} className="flex items-center gap-2"><input type="checkbox" checked={d.brands.includes(b.key)} onChange={() => set({ brands: toggle(d.brands, b.key) })} /> {b.name}</label>
            ))}
          </div>
        </fieldset>
      )}
      {categories.length > 0 && (
        <fieldset>
          <legend className="label">Categories</legend>
          <div className="grid max-h-56 gap-x-5 gap-y-2 overflow-y-auto sm:grid-cols-2">
            {categories.map((c) => (
              <label key={c} className="flex items-center gap-2"><input type="checkbox" checked={d.categories.includes(c)} onChange={() => set({ categories: toggle(d.categories, c) })} /> {categoryLabel(c)}</label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <label className="label" htmlFor="product-search">Products</label>
        <input
          className="input" id="product-search" type="search" autoComplete="off" placeholder="Search by name or SKU to add one" value={q}
          onChange={(e) => setQ(e.target.value)}
          // Enter here shouldn't save the whole promotion.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
        {terms.length > 0 && (
          <ul className="mt-1.5 divide-y divide-line overflow-hidden rounded-md border border-line">
            {matches.map((p) => (
              <li key={p.key}>
                <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-panel" onClick={() => { set({ skus: [...d.skus, ...p.skus.filter((s) => !picked.has(s.toLowerCase()))] }); setQ(""); }}>
                  <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{p.skus.length > 1 ? `${p.skus.length} options` : p.skus[0]}</span></span>
                  <span className="shrink-0 text-accent">Add</span>
                </button>
              </li>
            ))}
            {!matches.length && <li className="px-3 py-2 text-muted">Nothing else matches.</li>}
          </ul>
        )}
        {d.skus.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Products picked">
            {d.skus.map((s) => (
              <li key={s} className="inline-flex max-w-full items-center gap-1.5 rounded bg-panel py-1 pl-2.5 pr-1 text-xs">
                <span className="truncate">{nameOf.get(s.trim().toLowerCase()) ?? "Not in the catalog"} <span className="text-muted">({s})</span></span>
                <button type="button" className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-line" aria-label={`Remove ${s}`} onClick={() => set({ skus: d.skus.filter((x) => x !== s) })}>
                  <span className="icon-[lucide--x] h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
