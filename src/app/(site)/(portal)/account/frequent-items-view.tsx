"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { flyToCart, useCart } from "@/components/cart";
import { usd } from "@/lib/money";
import type { CatalogItem } from "@/lib/catalog";

/** One item, as the server sends it (dates as ISO strings). */
export type FrequentRow = {
  store: string;
  productId: number;
  variationId: number;
  name: string;
  orders: number;
  units: number;
  lastOrdered: string;
  usual: number;
  item: CatalogItem | null;
};

type Sort = "most" | "recent" | "name";

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Account → Frequently purchased: what they order most, to add back to the cart in one click. */
export function FrequentItemsView({ rows }: { rows: FrequentRow[] }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("most");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = needle ? rows.filter((r) => `${r.name} ${r.item?.sku ?? ""} ${r.item?.brandName ?? ""}`.toLowerCase().includes(needle)) : [...rows];
    if (sort === "recent") list.sort((a, b) => b.lastOrdered.localeCompare(a.lastOrdered));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [rows, q, sort]);

  if (!rows.length) {
    return (
      <div className="card flex flex-col items-center gap-3 py-12 text-center">
        <span className="icon-[lucide--repeat] h-10 w-10 text-muted" aria-hidden="true" />
        <p className="font-medium">Nothing here yet</p>
        <p className="max-w-sm text-sm text-muted">Once you&apos;ve placed a few orders, the items you buy most show up here so you can reorder them in one click.</p>
        <Link href="/inventory" className="btn mt-2">Browse inventory</Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="icon-[lucide--search] pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <span className="sr-only">Search</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your items" className="input pl-9" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="input w-auto">
            <option value="most">Most ordered</option>
            <option value="recent">Recently ordered</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      {!shown.length && <p className="text-sm text-muted">No items match &ldquo;{q}&rdquo;.</p>}

      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {shown.map((r) => (
          <Row key={`${r.store}:${r.productId}:${r.variationId}`} row={r} />
        ))}
      </ul>
    </div>
  );
}

function Row({ row }: { row: FrequentRow }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  const it = row.item;
  const href = `/inventory/${row.store}/${row.productId}${row.variationId ? `?v=${row.variationId}` : ""}`;
  const orderable = Boolean(it && it.inStock && !it.restriction && it.dealerPrice !== null);

  const add = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!it || !orderable) return;
    cart.add({ id: it.id, name: it.name, sku: it.sku, brandName: it.brandName, store: it.store, unitPrice: it.dealerPrice!, minQuantity: it.minQuantity, imageUrl: it.imageUrl }, row.usual);
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
    void flyToCart(e.currentTarget).then(cart.bump);
  };

  return (
    <li className="flex flex-wrap items-center gap-4 p-4 sm:flex-nowrap">
      <Link href={it ? href : "#"} aria-disabled={!it} className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md bg-panel ring-1 ring-line">
        {it?.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.imageUrl} alt="" className="h-full w-full object-contain p-1.5" loading="lazy" />
        ) : (
          <span className="icon-[lucide--package] h-8 w-8 text-muted" aria-hidden="true" />
        )}
      </Link>

      <div className="min-w-0 flex-1">
        {it ? (
          <Link href={href} className="line-clamp-2 font-medium hover:text-accent">{row.name}</Link>
        ) : (
          <p className="line-clamp-2 font-medium text-muted">{row.name}</p>
        )}
        <p className="text-xs text-muted">
          {[it?.brandName, it?.sku && `SKU ${it.sku}`].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-1 text-xs">
          <span className="font-medium text-accent">
            Ordered {row.orders === 1 ? "once" : `${row.orders} times`}
          </span>
          <span className="text-muted"> · {row.units.toLocaleString()} unit{row.units === 1 ? "" : "s"} · last on {fmtDate(row.lastOrdered)}</span>
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
        {!it ? (
          <span className="badge bg-panel text-muted">No longer available</span>
        ) : (
          <>
            <span className="text-lg font-semibold">{it.dealerPrice !== null ? usd(it.dealerPrice) : "—"}</span>
            {!it.inStock ? (
              <Link href={href} className="badge bg-red-50 text-red-700 hover:underline">Out of stock</Link>
            ) : it.restriction ? (
              <span className="badge bg-amber-50 text-amber-800" title={it.restriction}>Can&apos;t order</span>
            ) : null}
            {orderable && (
              <button
                type="button"
                onClick={add}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-white shadow-sm transition hover:bg-accent-dark active:scale-95"
                title={`Adds ${row.usual}, about what you order each time`}
              >
                {added ? (
                  <>
                    <span className="icon-[lucide--check] h-4 w-4" aria-hidden="true" /> Added
                  </>
                ) : (
                  <>
                    <span className="icon-[lucide--shopping-cart] h-4 w-4" aria-hidden="true" /> Add {row.usual} to Cart
                  </>
                )}
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
