"use client";

import { useEffect, useState } from "react";
import type { AdminProduct } from "@/app/api/admin/products/route";
import { FieldError } from "@/components/field-error";
import type { Values } from "@/lib/admin-data/defs";
import { usd } from "@/lib/money";
import { api } from "./api";

type Linked = { state: "none" | "loading" } | { state: "error"; error: string } | { state: "done"; product: AdminProduct | null };

const find = (params: Record<string, string>) => api<{ products: AdminProduct[] }>(`/api/admin/products?${new URLSearchParams(params)}`, { cache: "no-store" });

/** The synced product these settings point at: by WooCommerce ids, or (older settings) by SKU. */
function queryFor(v: Values): string {
  if (typeof v.store !== "string") return "";
  if (typeof v.productId === "number") return JSON.stringify({ store: v.store, productId: String(v.productId), variationId: String(v.variationId ?? 0) });
  return typeof v.sku === "string" && v.sku ? JSON.stringify({ store: v.store, sku: v.sku }) : "";
}

export function useLinkedProduct(v: Values): Linked {
  const key = queryFor(v);
  const [found, setFound] = useState<{ key: string; result: Linked } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void find(JSON.parse(key) as Record<string, string>).then((r) => {
      if (!cancelled) setFound({ key, result: r.ok ? { state: "done", product: r.data.products[0] ?? null } : { state: "error", error: r.error } });
    });
    return () => {
      cancelled = true;
    };
  }, [key]);
  if (!key) return { state: "none" };
  return found?.key === key ? found.result : { state: "loading" };
}

function Line({ p }: { p: AdminProduct }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {p.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.imageUrl} alt="" className="h-10 w-10 shrink-0 rounded border border-line bg-white object-contain" />
      ) : (
        <span className="h-10 w-10 shrink-0 rounded border border-line bg-panel" />
      )}
      <span className="min-w-0">
        <span className="block truncate font-medium">{p.name}</span>
        <span className="block truncate text-xs text-muted">{p.sku ?? "No SKU"} · {p.retailPrice !== null ? `retail ${usd(p.retailPrice)}` : "no retail price"}</span>
      </span>
    </span>
  );
}

/** Which product the settings are for: search the synced catalog and pick one. */
export function ProductPicker({ values, linked, onPatch, error }: { values: Values; linked: Linked; onPatch: (patch: Values) => void; error?: string }) {
  const [changing, setChanging] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; products: AdminProduct[]; error?: string } | null>(null);
  const term = q.trim();

  useEffect(() => {
    if (term.length < 2) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const r = await find({ q: term });
      if (!cancelled) setFound({ q: term, products: r.ok ? r.data.products : [], error: r.ok ? undefined : r.error });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [term]);

  function pick(p: AdminProduct) {
    onPatch({ store: p.store, productId: p.productId, variationId: p.variationId, sku: p.sku ?? null, label: p.name });
    setQ("");
    setChanging(false);
  }

  const name = String(values.label || values.sku || "This product");
  return (
    <div>
      <label className="label is-required" htmlFor="f-product">Product</label>
      {linked.state !== "none" && (
        <div className="flex items-center justify-between gap-3 rounded border border-line p-2 text-sm">
          {linked.state === "done" && linked.product ? <Line p={linked.product} /> : <span className="text-muted">{linked.state === "loading" ? "Loading…" : linked.state === "error" ? `${name}. ${linked.error}` : `${name} isn't in the synced catalog (it may have been removed from the store).`}</span>}
          <button type="button" className="btn-ghost shrink-0" onClick={() => setChanging((c) => !c)}>{changing ? "Cancel" : "Change"}</button>
        </div>
      )}
      {(linked.state === "none" || changing) && (
        <div className={linked.state === "none" ? "" : "mt-2"}>
          <input id="f-product" type="search" autoComplete="off" className="input" placeholder="Search by name or SKU" value={q} aria-invalid={Boolean(error)} aria-describedby={error ? "f-product-error" : undefined} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
          {term.length >= 2 && (
            <ul className="mt-1.5 max-h-80 divide-y divide-line overflow-y-auto rounded border border-line text-sm">
              {found?.q !== term ? (
                <li className="px-3 py-2 text-muted">Searching…</li>
              ) : found.error || !found.products.length ? (
                <li className="px-3 py-2 text-muted">{found.error ?? "No products match."}</li>
              ) : (
                found.products.map((p) => (
                  <li key={`${p.store}:${p.productId}:${p.variationId}`}>
                    <button type="button" className="w-full px-3 py-2 text-left hover:bg-panel" onClick={() => pick(p)}><Line p={p} /></button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
      <FieldError id="f-product-error">{error}</FieldError>
    </div>
  );
}

/** What dealers will pay and see with this price: under the dealer price box. */
export function PricePreview({ values, linked }: { values: Values; linked: Linked }) {
  if (linked.state !== "done" || !linked.product) return null;
  const { retailPrice, regularPrice: regular, brandDiscountPercent } = linked.product;
  const price = typeof values.dealerPrice === "number" ? values.dealerPrice : null;
  // The form only renders in the browser, and this is redrawn with every change.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const ended = typeof values.saleEnds === "string" && Date.parse(values.saleEnds) <= now;
  const scheduled = typeof values.saleStarts === "string" && Date.parse(values.saleStarts) > now;
  let tone = "border-line bg-panel";
  let verdict = "Dealers pay the regular dealer price.";
  if (price !== null && ended) {
    tone = "border-amber-200 bg-amber-50 text-amber-900";
    verdict = "The dates have passed, so dealers pay the regular price again.";
  } else if (price !== null) {
    verdict = `Dealers pay ${usd(price)}.`;
    if (regular !== null && price < regular) {
      tone = "border-green-200 bg-green-50 text-green-900";
      verdict = `Dealers see ${usd(price)} with ${usd(regular)} crossed out (save ${Math.round((1 - price / regular) * 100)}%).`;
    } else if (regular !== null && price > regular) {
      tone = "border-amber-200 bg-amber-50 text-amber-900";
      verdict = `This is higher than the regular dealer price. Dealers pay ${usd(price)}.`;
    }
    if (scheduled) verdict += ` Starts ${new Date(String(values.saleStarts)).toLocaleString()}; until then they pay the regular price.`;
  }
  return (
    <div className="mt-2 space-y-1 text-sm">
      <p className="text-muted">
        Retail {retailPrice !== null ? usd(retailPrice) : "—"} · Regular dealer price {regular !== null ? usd(regular) : "—"}
        {brandDiscountPercent ? ` (${brandDiscountPercent}% off retail)` : ""}
      </p>
      <p role="status" className={`rounded border px-3 py-2 ${tone}`}>{verdict}</p>
    </div>
  );
}
