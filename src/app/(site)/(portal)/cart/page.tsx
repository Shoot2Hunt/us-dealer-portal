"use client";

import Link from "next/link";
import { useCart, type CartItemDetails, type CartLine } from "@/components/cart";
import { usd } from "@/lib/money";
import { useConfirm } from "@/components/confirm-dialog";

/** Brands together (each ships as its own order), in the order they were first added. */
function sortByBrand(lines: CartLine[]) {
  const order = [...new Set(lines.map((l) => l.brandName))];
  return [...lines].sort((a, b) => order.indexOf(a.brandName) - order.indexOf(b.brandName));
}

export default function CartPage() {
  const cart = useCart();
  const [confirm, confirmDialog] = useConfirm();
  if (!cart.lines.length) {
    return (
      <div className="card mx-auto flex max-w-md flex-col items-center gap-2 py-10 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-soft text-accent">
          <span className="icon-[lucide--package-open] h-8 w-8" aria-hidden="true" />
        </span>
        <p className="font-display text-lg font-semibold">Your cart is empty.</p>
        <Link href="/inventory" className="btn mt-2"><span className="icon-[lucide--boxes] h-4 w-4" aria-hidden="true" /> Browse inventory</Link>
      </div>
    );
  }

  const itemsLabel = `${cart.count.toLocaleString()} item${cart.count === 1 ? "" : "s"}`;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1fr_300px]">
      {confirmDialog}
      <section className="rounded-lg border border-line bg-surface px-5 pb-4 pt-5 sm:px-6">
        <div className="flex items-end justify-between border-b border-line pb-2">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Shopping cart</h1>
            <button
              type="button"
              onClick={async () => {
                const ok = await confirm({
                  title: "Remove everything from your cart?",
                  body: `All ${itemsLabel} will be removed.`,
                  confirmLabel: "Remove all",
                  cancelLabel: "Keep items",
                  tone: "danger",
                  icon: "icon-[lucide--trash-2]",
                });
                if (ok) cart.clear();
              }}
              className="mt-1 text-sm text-accent hover:text-accent-dark hover:underline"
            >
              Remove all items
            </button>
          </div>
          <span className="hidden text-sm text-muted sm:block">Price</span>
        </div>

        {cart.priceNotice && (
          <p className="mt-4 flex items-start gap-2 rounded-md bg-accent-soft px-3 py-2 text-sm text-accent-dark">
            <span className="icon-[lucide--info] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {cart.priceNotice}
          </p>
        )}

        <ul className="divide-y divide-line">
          {sortByBrand(cart.lines).map((l) => (
            <CartRow key={l.id} line={l} details={cart.details[l.id]} />
          ))}
        </ul>

        <p className="border-t border-line pt-3 text-right text-lg">
          Subtotal ({itemsLabel}): <span className="font-bold tabular-nums">{usd(cart.total)}</span>
        </p>
      </section>

      <aside className="space-y-3 rounded-lg border border-line border-t-4 border-t-accent bg-surface p-5 shadow-sm lg:sticky lg:top-24">
        <p className="text-lg">
          Subtotal ({itemsLabel}): <span className="font-bold tabular-nums">{usd(cart.total)}</span>
        </p>
        <Link href="/checkout" className="btn-accent w-full rounded-full py-2.5">
          Proceed to checkout <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
        </Link>
        <p className="text-xs text-muted">One checkout and one payment, even across brands. Stock and prices are re-checked when you place the order.</p>
      </aside>
    </div>
  );
}

function CartRow({ line: l, details }: { line: CartLine; details?: CartItemDetails }) {
  const cart = useCart();
  const atMin = l.quantity <= l.minQuantity;
  const setQty = (q: number) => cart.setQuantity(l.id, Math.max(l.minQuantity, q));
  const title = <span className="line-clamp-2">{l.name}</span>;

  return (
    <li className="grid animate-fade-in grid-cols-[96px_1fr] gap-x-4 gap-y-2 py-5 sm:grid-cols-[160px_1fr_auto] sm:gap-x-6">
      {/* Photo */}
      <div className="row-span-2 sm:row-span-1">
        {l.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={l.imageUrl} alt="" loading="lazy" className="aspect-square w-full rounded-md bg-surface object-contain" />
        ) : (
          <div className="flex aspect-square w-full items-center justify-center rounded-md bg-panel text-muted/50" aria-hidden="true">
            <span className="icon-[lucide--image] h-10 w-10" />
          </div>
        )}
      </div>

      {/* Details */}
      <div className="min-w-0 space-y-1 text-sm">
        <p className="text-lg font-medium leading-snug">
          {details ? (
            <Link href={details.href} className="hover:text-accent hover:underline">{title}</Link>
          ) : (
            title
          )}
        </p>
        <Stock line={l} details={details} />
        <p>
          <span className="text-muted">Sold by </span>
          <span className="font-medium text-accent">{l.brandName}</span>
        </p>
        <p className="text-xs"><span className="font-semibold">SKU:</span> {l.sku ?? "—"}</p>
        <p className="text-xs"><span className="font-semibold">Price each:</span> {usd(l.unitPrice)}</p>
        {l.minQuantity > 1 && <p className="text-xs"><span className="font-semibold">Minimum order:</span> {l.minQuantity}</p>}

        {/* Quantity and actions */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-2">
          <div className="inline-flex h-9 items-center rounded-full border-2 border-accent bg-surface">
            <button
              type="button"
              onClick={() => (atMin ? cart.remove(l.id) : setQty(l.quantity - 1))}
              className="flex h-full w-9 items-center justify-center rounded-l-full text-fg transition hover:bg-accent-soft"
              aria-label={atMin ? `Remove ${l.name}` : `Decrease quantity of ${l.name}`}
            >
              <span className={`${atMin ? "icon-[lucide--trash-2]" : "icon-[lucide--minus]"} h-4 w-4`} aria-hidden="true" />
            </button>
            <input
              type="number"
              min={l.minQuantity}
              value={l.quantity}
              onChange={(e) => setQty(Number(e.target.value) || l.minQuantity)}
              aria-label={`Quantity of ${l.name}`}
              className="w-12 [appearance:textfield] bg-transparent text-center font-semibold tabular-nums outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button
              type="button"
              onClick={() => setQty(l.quantity + 1)}
              className="flex h-full w-9 items-center justify-center rounded-r-full text-fg transition hover:bg-accent-soft"
              aria-label={`Increase quantity of ${l.name}`}
            >
              <span className="icon-[lucide--plus] h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center divide-x divide-line text-sm">
            <button type="button" onClick={() => cart.remove(l.id)} className="pr-3 text-accent hover:text-accent-dark hover:underline">
              Delete
            </button>
            {details && (
              <Link href={details.href} className="pl-3 text-accent hover:text-accent-dark hover:underline">
                View product
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Line total, with the cents raised */}
      <div className="col-start-2 sm:col-start-3 sm:text-right">
        <Price amount={l.unitPrice * l.quantity} />
        {l.quantity > 1 && <p className="text-xs text-muted">{usd(l.unitPrice)} each</p>}
      </div>
    </li>
  );
}

/** "$13⁹⁹": dollar sign and cents small and raised, dollars large. */
function Price({ amount }: { amount: number }) {
  const [dollars, cents] = amount.toFixed(2).split(".");
  return (
    <p className="font-bold leading-none tabular-nums" aria-label={usd(amount)}>
      <span className="align-top text-xs">$</span>
      <span className="text-2xl">{Number(dollars).toLocaleString("en-US")}</span>
      <span className="align-top text-xs">{cents}</span>
    </p>
  );
}

/** In stock / low stock / not enough / out of stock, from the live check. */
function Stock({ line, details }: { line: CartLine; details?: CartItemDetails }) {
  if (!details) return null;
  const { stockStatus, stockQuantity } = details;
  if (stockStatus === "outofstock" || stockQuantity === 0) return <p className="font-medium text-red-700">Out of stock</p>;
  if (stockStatus === "onbackorder") return <p className="font-medium text-amber-700">On backorder</p>;
  if (stockQuantity !== null && line.quantity > stockQuantity) {
    return <p className="font-medium text-red-700">Only {stockQuantity} available: lower the quantity to order</p>;
  }
  if (stockQuantity !== null && stockQuantity <= 5) return <p className="font-medium text-amber-700">Only {stockQuantity} left in stock</p>;
  return <p className="font-medium text-green-700">In stock</p>;
}
