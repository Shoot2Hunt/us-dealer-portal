import Link from "next/link";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, inventory, orderLines, orders, storeOrders, type User } from "@/lib/db";
import { getInvoices, formatDue } from "@/lib/invoices";
import { OrderStatus, fulfilmentStatus } from "@/components/status";
import { usd } from "@/lib/money";
import { setOrderArchived } from "./actions";

/** "archived" is its own sidebar section (Archived orders), without the Current/Unpaid/All tabs. */
export type OrdersView = "current" | "unpaid" | "all" | "archived";
const VIEWS: [OrdersView, string][] = [["current", "Current"], ["unpaid", "Unpaid"], ["all", "All orders"]];
const SHOWN = 10;
/** Products shown on each order card; the rest are counted. */
const LINES_SHOWN = 4;
const OPEN = ["pending_approval", "processing", "awaiting_payment", "payment_problem"] as const;
const TZ = "America/Denver";

/**
 * Account → My orders: the dealer's latest orders as cards, Current / Unpaid / All. The full list
 * is /orders. Archived orders are left out of Current and All (not Unpaid: money owed stays in view)
 * and listed under Archived orders.
 */
export async function AccountOrders({ user, view }: { user: User; view: OrdersView }) {
  const invoices = view === "unpaid" ? (await getInvoices(user.id)).invoices : [];
  const unpaidIds = [...new Set(invoices.map((i) => i.orderId))];

  const rows =
    view === "unpaid" && !unpaidIds.length
      ? []
      : await db()
          .select()
          .from(orders)
          .where(
            and(
              eq(orders.userId, user.id),
              view === "current" ? inArray(orders.status, [...OPEN]) : undefined,
              view === "unpaid" ? inArray(orders.id, unpaidIds) : undefined,
              view === "current" || view === "all" ? isNull(orders.archivedAt) : undefined,
              view === "archived" ? isNotNull(orders.archivedAt) : undefined,
            ),
          )
          .orderBy(desc(orders.createdAt))
          // Current drops shipped orders below, so fetch a few extra.
          .limit(view === "current" ? SHOWN * 3 : SHOWN);

  const ids = rows.map((o) => o.id);
  const [lines, sos] = ids.length
    ? await Promise.all([
        db()
          .select({
            orderId: orderLines.orderId, name: orderLines.name, sku: orderLines.sku, quantity: orderLines.quantity,
            unitPrice: orderLines.unitPrice, discount: orderLines.discount, imageUrl: inventory.imageUrl,
          })
          .from(orderLines)
          .leftJoin(
            inventory,
            and(eq(inventory.store, orderLines.store), eq(inventory.productId, orderLines.productId), eq(inventory.variationId, orderLines.variationId)),
          )
          .where(inArray(orderLines.orderId, ids)),
        db().select({ orderId: storeOrders.orderId, wooStatus: storeOrders.wooStatus }).from(storeOrders).where(inArray(storeOrders.orderId, ids)),
      ])
    : [[], []];
  const wooOf = (id: string) => sos.filter((s) => s.orderId === id).map((s) => s.wooStatus);
  // "Current": still on its way, so not once every brand has shipped it.
  const shown = (view === "current" ? rows.filter((o) => fulfilmentStatus(o.status, wooOf(o.id))?.[0] !== "Shipped") : rows).slice(0, SHOWN);

  return (
    <div className="space-y-5">
      {view !== "archived" && <nav aria-label="Which orders" className="inline-flex rounded-xl bg-panel p-1 text-sm">
        {VIEWS.map(([v, label]) => (
          <Link
            key={v}
            href={`/account?tab=orders${v === "current" ? "" : `&view=${v}`}`}
            aria-current={view === v ? "page" : undefined}
            className="rounded-lg px-6 py-1.5 text-muted transition-colors hover:text-fg aria-[current=page]:bg-surface aria-[current=page]:font-medium aria-[current=page]:text-fg aria-[current=page]:shadow-sm aria-[current=page]:ring-1 aria-[current=page]:ring-line"
          >
            {label}
          </Link>
        ))}
      </nav>}

      {!shown.length && (
        <div className="card flex flex-col items-center gap-2 py-12 text-center">
          <span className="icon-[lucide--package-open] h-10 w-10 text-muted" aria-hidden="true" />
          <p className="font-medium">
            {view === "current" ? "No orders on their way." : view === "unpaid" ? "Nothing unpaid. You're all caught up." : view === "archived" ? "No archived orders." : "No orders yet."}
          </p>
          {view === "archived" ? (
            <p className="text-sm text-muted">Archive an order from My orders to tidy your list. It stays here, and you can restore it any time.</p>
          ) : (
            <Link href="/inventory" className="btn mt-2">Browse inventory</Link>
          )}
        </div>
      )}

      {shown.map((o) => {
        const mine = lines.filter((l) => l.orderId === o.id);
        const items = mine.reduce((n, l) => n + l.quantity, 0);
        const invoice = invoices.find((i) => i.orderId === o.id);
        const a = o.shippingAddress;
        const placed = o.createdAt;
        return (
          <article key={o.id} className="card space-y-4">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <h3 className="text-lg font-semibold">Order #: {o.number}</h3>
                <p className="text-sm text-muted">
                  {items} product{items === 1 ? "" : "s"} | By {user.name} |{" "}
                  {placed.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ })},{" "}
                  {placed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: TZ })}
                </p>
              </div>
              <div className="flex gap-2">
                {invoice && invoice.balance > 0 && <Link href={`/billing?pay=${o.id}`} className="btn-accent text-sm">Pay {usd(invoice.balance)}</Link>}
                <Link href={`/orders/${o.id}`} className="btn-ghost text-sm">View order</Link>
                <form action={setOrderArchived}>
                  <input type="hidden" name="orderId" value={o.id} />
                  <input type="hidden" name="archive" value={o.archivedAt ? "0" : "1"} />
                  <button className="btn-ghost text-sm" title={o.archivedAt ? "Move back to My orders" : "Move to Archived orders"}>
                    <span className={`${o.archivedAt ? "icon-[lucide--archive-restore]" : "icon-[lucide--archive]"} h-4 w-4`} aria-hidden="true" />
                    {o.archivedAt ? "Restore" : "Archive"}
                  </button>
                </form>
              </div>
            </header>

            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted">Status:</dt>
              <dd><OrderStatus status={o.status} woo={wooOf(o.id)} /></dd>
              {invoice && (
                <>
                  <dt className="text-muted">Due:</dt>
                  <dd className={invoice.daysPastDue > 0 ? "font-medium text-red-700 dark:text-red-400" : ""}>
                    {formatDue(invoice.dueDate)}
                    {invoice.daysPastDue > 0 && ` (${invoice.daysPastDue} day${invoice.daysPastDue === 1 ? "" : "s"} past due)`}
                  </dd>
                </>
              )}
              <dt className="text-muted">Ship to:</dt>
              <dd>
                {a ? [a.company, a.address1, a.address2, `${a.city}, ${a.state} ${a.postcode}`].filter(Boolean).join(", ") : "—"}
                {o.poNumber && <span className="text-muted">, PO: {o.poNumber}</span>}
              </dd>
              <dt className="font-semibold">Total:</dt>
              <dd className="font-semibold">USD {Number(o.total).toFixed(2)}</dd>
            </dl>

            {mine.length > 0 && (
              <ul className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                {mine.slice(0, LINES_SHOWN).map((l, i) => (
                  <li key={i} className="flex gap-4">
                    <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-panel">
                      {l.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={l.imageUrl} alt="" className="h-full w-full object-contain" loading="lazy" />
                      ) : (
                        <span className="icon-[lucide--package] h-8 w-8 text-muted" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 text-sm">
                      <p className="line-clamp-2 font-medium">{l.name}</p>
                      <p className="mt-1 text-muted">
                        Quantity: {l.quantity}x = USD {(Number(l.unitPrice) * l.quantity - Number(l.discount ?? 0)).toFixed(2)}
                      </p>
                      {l.sku && <p className="text-muted">SKU: {l.sku}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {mine.length > LINES_SHOWN && (
              <Link href={`/orders/${o.id}`} className="inline-block text-sm text-accent hover:underline">
                + {mine.length - LINES_SHOWN} more product{mine.length - LINES_SHOWN === 1 ? "" : "s"}
              </Link>
            )}
          </article>
        );
      })}

      {shown.length > 0 && (
        <Link href="/orders" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          See all orders, with search <span className="icon-[lucide--arrow-right] h-4 w-4" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
