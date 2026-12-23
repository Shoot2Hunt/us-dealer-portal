import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, orders, payments, storeOrders, users } from "@/lib/db";
import { getTransactionStatus, merchantByKey, voidTransaction } from "@/lib/authnet";
import { setWooOrderStatus } from "@/lib/woo/orders";
import { isStoreKey, storeName } from "@/lib/woo/stores";
import { usd } from "@/lib/money";
import { adminNotifyEmails, appUrl, sendEmail } from "@/lib/email";
import { orderShipped } from "@/lib/email-templates";

/** Payments where money was taken (or is being taken) through Authorize.net. */
const LIVE = ["authorized", "captured", "pending_settlement"] as const;
/** Amounts still owed but not paid: nothing to give back, just stop asking for them. */
const OWED = ["awaiting_check", "invoiced"] as const;
/** Authorize.net statuses meaning the money is already back (or was never taken). */
const ALREADY_UNDONE = new Set(["voided", "refundSettledSuccessfully", "refundPendingSettlement", "declined", "returnedItem", "expired", "couldNotVoid"]);
/** Woo statuses that count as cancelled ("trash": trashed or deleted in WooCommerce). */
export const WOO_DONE = new Set(["cancelled", "refunded", "failed", "trash"]);

export type CancelResult = { ok: boolean; done: string[]; problems: string[] };

/**
 * Cancel a portal order: void its card/ACH payments in Authorize.net (or record a void or
 * refund already made there), drop amounts still owed, cancel each brand's WooCommerce
 * order, and mark the portal order cancelled.
 *
 * A payment that can't be voided (it has settled) stops the cancel, unless `alreadyRefunded`
 * says it was refunded in Authorize.net by hand.
 */
export async function cancelPortalOrder(orderId: string, opts: { alreadyRefunded?: boolean; by: string }): Promise<CancelResult> {
  const done: string[] = [];
  const problems: string[] = [];
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return { ok: false, done, problems: ["Order not found."] };

  const ps = await db().select().from(payments).where(eq(payments.orderId, orderId));
  const markVoided = (id: number, note: string) =>
    db().update(payments).set({ status: "voided", error: note, updatedAt: new Date() }).where(eq(payments.id, id));

  // 1. Money.
  for (const p of ps.filter((x) => (LIVE as readonly string[]).includes(x.status))) {
    const label = `${p.method === "ach" ? "ACH" : "Card"} ${usd(Number(p.amount) + Number(p.fee))}${p.last4 ? ` ending ${p.last4}` : ""}${p.store ? ` (${storeName(p.store)})` : ""}`;
    if (!p.transId) {
      await markVoided(p.id, `Cancelled by ${opts.by}`);
      done.push(`${label}: marked voided`);
      continue;
    }
    const status = await getTransactionStatus(merchantByKey(p.merchant), p.transId);
    if (status && ALREADY_UNDONE.has(status)) {
      await markVoided(p.id, `Already ${status} in Authorize.net; order cancelled by ${opts.by}`);
      done.push(`${label}: already ${status === "voided" ? "voided" : "refunded"} in Authorize.net`);
      continue;
    }
    const r = await voidTransaction(merchantByKey(p.merchant), p.transId);
    if (r.ok || /already been voided/i.test(r.error ?? "")) {
      await markVoided(p.id, `Voided by ${opts.by}`);
      done.push(`${label}: voided in Authorize.net (not charged)`);
    } else if (opts.alreadyRefunded) {
      await markVoided(p.id, `Refunded in Authorize.net by hand; order cancelled by ${opts.by}`);
      done.push(`${label}: recorded as refunded in Authorize.net`);
    } else {
      problems.push(
        `${label} (transaction ${p.transId}) couldn't be voided: ${r.error ?? "no reason given"}. If it has settled, refund it in Authorize.net, then cancel again with "Already refunded" ticked.`,
      );
    }
  }
  if (problems.length) return { ok: false, done, problems };

  const owed = ps.filter((x) => (OWED as readonly string[]).includes(x.status));
  if (owed.length) {
    await db().update(payments).set({ status: "voided", error: `Order cancelled by ${opts.by}`, updatedAt: new Date() }).where(inArray(payments.id, owed.map((x) => x.id)));
    done.push(`${owed.length} unpaid amount${owed.length === 1 ? "" : "s"} no longer owed`);
  }

  // 2. Each brand's WooCommerce order (stock goes back when Woo cancels it).
  const sos = await db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
  for (const so of sos) {
    if (!so.wooOrderId || !isStoreKey(so.store) || WOO_DONE.has(so.wooStatus ?? "")) continue;
    try {
      await setWooOrderStatus(so.store, so.wooOrderId, "cancelled", `Cancelled from the dealer portal by ${opts.by}.`);
      await db().update(storeOrders).set({ wooStatus: "cancelled", updatedAt: new Date() }).where(eq(storeOrders.id, so.id));
      done.push(`WooCommerce order #${so.wooOrderId} cancelled`);
    } catch (err) {
      problems.push(`Couldn't cancel WooCommerce order #${so.wooOrderId} (${so.store}): ${err instanceof Error ? err.message : String(err)}. Cancel it in WooCommerce.`);
    }
  }

  // 3. The portal order.
  await db().update(orders).set({ status: "cancelled", invoiceOpen: false }).where(eq(orders.id, orderId));
  done.push(`Order #${order.number} marked cancelled`);
  return { ok: problems.length === 0, done, problems };
}

/**
 * From the Woo webhook: once every brand's part of a portal order is cancelled in
 * WooCommerce, mark the portal order cancelled and stop asking for unpaid amounts.
 * Card/ACH money is not touched here; it's listed on the admin order page to void or refund.
 */
export async function cancelIfAllStoresCancelled(orderId: string) {
  const sos = await db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
  if (!sos.length || !sos.every((s) => !s.wooOrderId || WOO_DONE.has(s.wooStatus ?? ""))) return false;
  // Every brand's order failed in WooCommerce: Failed. Otherwise (any cancelled, refunded or trashed): Cancelled.
  const live = sos.filter((s) => s.wooOrderId);
  const status = live.length && live.every((s) => s.wooStatus === "failed") ? "failed" : "cancelled";
  await db()
    .update(payments)
    .set({ status: "voided", error: `Order ${status} in WooCommerce`, updatedAt: new Date() })
    .where(and(eq(payments.orderId, orderId), inArray(payments.status, [...OWED])));
  await db().update(orders).set({ status, invoiceOpen: false }).where(eq(orders.id, orderId));
  return true;
}

/**
 * From the Woo webhook, after a brand's WooCommerce status was copied to store_orders:
 *   - Cancelled, refunded, failed or trashed: once every brand is, the portal order is
 *     Cancelled (or Failed), and unpaid amounts are dropped (cancelIfAllStoresCancelled).
 *     Card/ACH money isn't touched: the admins are emailed to void or refund it.
 *   - Reopened in WooCommerce after the portal order was cancelled: its payments were already
 *     voided, so it isn't reopened automatically; the admins are emailed to sort it out.
 *   - Completed (shipped): the dealer gets a "your order shipped" email with tracking, unless
 *     they turned shipping emails off (Account → Notifications).
 * Shipped (Completed) and the other statuses show per brand on the order, and as Shipped or
 * Partly shipped on the order lists (fulfilmentStatus in src/components/status.tsx).
 */
export async function applyWooStatus(orderId: string, storeKey: string, wooOrderId: number, before: string | null, after: string) {
  if (before === after) return;
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return;
  const brand = isStoreKey(storeKey) ? storeName(storeKey) : storeKey;

  if (WOO_DONE.has(after)) {
    if (["cancelled", "failed"].includes(order.status)) return;
    if (!(await cancelIfAllStoresCancelled(orderId))) return;
    // Money taken through Authorize.net isn't voided from a webhook: list it for the admins.
    const ps = await db().select().from(payments).where(eq(payments.orderId, orderId));
    const held = ps.filter((p) => (LIVE as readonly string[]).includes(p.status) || p.status === "settled");
    if (held.length) {
      await sendEmail({
        kind: "order.woo_cancelled",
        to: await adminNotifyEmails(),
        subject: `Action needed: order #${order.number} was cancelled in WooCommerce`,
        text: [
          `${brand} WooCommerce order #${wooOrderId} is now "${after}", so portal order #${order.number} was marked cancelled.`,
          `These payments still hold the dealer's money. Void or refund them in Authorize.net, or use Cancel on the order page (it voids what it can):`,
          ...held.map((p) => `- ${p.method === "ach" ? "ACH" : "Card"} ${usd(Number(p.amount) + Number(p.fee))} (${p.status})${p.transId ? `, transaction ${p.transId}` : ""}`),
          appUrl(`/admin/orders/${orderId}`),
        ].join("\n"),
      });
    }
    return;
  }

  if (after === "completed" && !["cancelled", "failed"].includes(order.status)) {
    await emailShipped(order, storeKey, brand);
    return;
  }

  if (before && WOO_DONE.has(before) && ["cancelled", "failed"].includes(order.status)) {
    await sendEmail({
      kind: "order.woo_reopened",
      to: await adminNotifyEmails(),
      subject: `Check order #${order.number}: reopened in WooCommerce`,
      text: [
        `${brand} WooCommerce order #${wooOrderId} went from "${before}" to "${after}", but portal order #${order.number} is ${order.status}.`,
        "Its payments were voided when it was cancelled, so the portal didn't reopen it. If it should ship, have the dealer place it again, or cancel it in WooCommerce again.",
        appUrl(`/admin/orders/${orderId}`),
      ].join("\n\n"),
    });
  }
}

/** "Your order shipped", once per brand: only on the change to Completed, which applyWooStatus sees once. */
async function emailShipped(order: typeof orders.$inferSelect, storeKey: string, brand: string) {
  const [dealer] = await db().select().from(users).where(eq(users.id, order.userId));
  if (!dealer || !dealer.notifyShipping || dealer.status !== "active") return;
  const sos = await db().select().from(storeOrders).where(eq(storeOrders.orderId, order.id));
  const mine = sos.find((s) => s.store === storeKey);
  await sendEmail({
    kind: "order.shipped",
    to: dealer.email,
    ...(await orderShipped({
      name: dealer.name,
      number: order.number,
      brandName: brand,
      tracking: mine?.tracking ?? null,
      multiBrand: sos.length > 1,
      url: appUrl(`/orders/${order.id}`),
    })),
  });
}
