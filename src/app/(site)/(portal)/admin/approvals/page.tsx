import Link from "next/link";
import { asc, eq, inArray } from "drizzle-orm";
import { db, orders, payments, storeOrders, users } from "@/lib/db";
import { requireCapability } from "@/lib/auth/session";
import { AUTH_EXPIRES_DAYS } from "@/lib/approve-order";
import { methodLabel, paymentLabel } from "@/components/status";
import { storeName } from "@/lib/woo/stores";
import { usd } from "@/lib/money";
import { ApprovalButtons } from "./approval-buttons";
import { NewDealerCheck } from "./new-dealer";
import { isPendingDealer } from "@/lib/auth/roles";

export const metadata = { title: "Order approvals" };

/** Warn this many days before a card authorization expires. */
const WARN_DAYS = 5;

/** Whole days since `d`. */
const daysSince = (d: Date) => Math.floor((Date.now() - d.getTime()) / 864e5);

/** New orders waiting for staff to approve them, oldest first. Approving charges the card. */
export default async function ApprovalsPage({ searchParams }: PageProps<"/admin/approvals">) {
  const [, sp] = await Promise.all([requireCapability("orders.approve"), searchParams]);
  const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);
  const done = list(sp.done);
  const problems = list(sp.problem);

  const rows = await db()
    .select({ order: orders, company: users.company, name: users.name, email: users.email, role: users.role, approvedBy: users.approvedBy })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.status, "pending_approval"))
    .orderBy(asc(orders.createdAt))
    .limit(200);
  const ids = rows.map((r) => r.order.id);
  const [ps, sos] = ids.length
    ? await Promise.all([db().select().from(payments).where(inArray(payments.orderId, ids)), db().select().from(storeOrders).where(inArray(storeOrders.orderId, ids))])
    : [[], []];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Order approvals</h1>
        <p className="text-sm text-muted">
          New orders wait here. Cards are authorized, not charged, until you approve; WooCommerce orders wait as Dealer Orders. Authorizations expire after {AUTH_EXPIRES_DAYS} days.
        </p>
      </div>

      {(done.length > 0 || problems.length > 0) && (
        <div role="status" className={`card space-y-2 text-sm ${problems.length ? "border-amber-300 bg-amber-50" : "border-green-200 bg-green-50"}`}>
          {done.map((d) => (
            <p key={d} className="flex items-start gap-2 text-green-900">
              <span className="icon-[lucide--check] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {d}
            </p>
          ))}
          {problems.map((p) => (
            <p key={p} className="flex items-start gap-2 text-amber-900">
              <span className="icon-[lucide--triangle-alert] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {p}
            </p>
          ))}
        </div>
      )}

      {!rows.length ? (
        <p className="card flex items-center gap-2 text-sm text-muted">
          <span className="icon-[lucide--circle-check] h-4 w-4 text-green-600" aria-hidden="true" /> Nothing waiting for approval.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map(({ order, company, name, email, role, approvedBy }) => {
            const newDealer = isPendingDealer({ role, approvedBy });
            const mine = ps.filter((p) => p.orderId === order.id && p.status !== "superseded");
            const brands = sos.filter((s) => s.orderId === order.id);
            const fees = mine.filter((p) => ["authorized", "captured", "pending_settlement", "settled"].includes(p.status)).reduce((s, p) => s + Number(p.fee), 0);
            const toCharge = mine.filter((p) => p.method === "card" && p.status === "authorized").reduce((s, p) => s + Number(p.amount) + Number(p.fee), 0);
            const ageDays = daysSince(order.createdAt);
            const expiresIn = AUTH_EXPIRES_DAYS - ageDays;
            const flags = [
              toCharge > 0 && expiresIn <= WARN_DAYS && (expiresIn > 0 ? `Card authorization expires in about ${expiresIn} day${expiresIn === 1 ? "" : "s"}` : "Card authorization has probably expired: reject and ask the dealer to reorder"),
              ...mine.filter((p) => p.error).map((p) => `${methodLabel(p.method)}${p.store ? ` (${storeName(p.store)})` : ""}: ${p.error}`),
              ...mine.filter((p) => p.status === "returned").map((p) => `ACH ${usd(Number(p.amount))} was returned`),
              ...brands.filter((s) => s.error).map((s) => `Not sent to ${storeName(s.store)}'s WooCommerce: ${s.error}`),
            ].filter(Boolean) as string[];
            return (
              <li key={order.id} className="card space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link href={`/admin/orders/${order.id}`} className="text-lg font-semibold hover:underline">Order #{order.number}</Link>
                    <p className="text-sm">
                      {company ?? name} <span className="text-muted">· {email}</span>
                    </p>
                    <p className="text-xs text-muted">
                      Placed {order.createdAt.toLocaleString("en-US", { timeZone: "America/Denver" })} ({ageDays === 0 ? "today" : `${ageDays} day${ageDays === 1 ? "" : "s"} ago`})
                      {order.poNumber && ` · PO ${order.poNumber}`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-semibold tabular-nums">{usd(Number(order.total) + fees)}</p>
                    {fees > 0 && <p className="text-xs text-muted">incl. {usd(fees)} card fees</p>}
                  </div>
                </div>

                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">Brands</p>
                    <p>{brands.map((s) => `${storeName(s.store)} ${usd(Number(s.subtotal))}`).join(" · ") || "—"}</p>
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-muted">Payment</p>
                    <ul>
                      {mine.map((p) => (
                        <li key={p.id}>
                          {methodLabel(p.method)}{p.last4 && ` …${p.last4}`} {usd(Number(p.amount) + Number(p.fee))}
                          <span className="text-muted"> · {paymentLabel(p.status)}{brands.length > 1 && p.store ? ` · ${storeName(p.store)}` : ""}</span>
                        </li>
                      ))}
                      {!mine.length && <li className="text-muted">Nothing owed (fully discounted)</li>}
                    </ul>
                  </div>
                </div>

                {newDealer && <NewDealerCheck userId={order.userId} />}

                {flags.length > 0 && (
                  <ul className="space-y-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    {flags.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="icon-[lucide--triangle-alert] mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {f}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex flex-wrap items-start justify-between gap-2 border-t border-line pt-3">
                  <Link href={`/admin/orders/${order.id}`} className="btn-ghost">Review order</Link>
                  <ApprovalButtons orderId={order.id} number={order.number} charge={toCharge > 0 ? usd(toCharge) : null} from="list" newDealer={newDealer} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
