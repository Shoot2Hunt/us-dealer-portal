import "server-only";
import { and, eq } from "drizzle-orm";
import { db, orders, payments, storeOrders, users } from "@/lib/db";
import { captureAuthorized, merchantByKey } from "@/lib/authnet";
import { cancelPortalOrder, type CancelResult } from "@/lib/cancel-order";
import { isClear } from "@/lib/orders";
import { balanceOf } from "@/lib/invoices";
import { addOrderNote, isHeldWooStatus, setWooOrderStatus, updateWooOrderDetails } from "@/lib/woo/orders";
import { isStoreKey, storeName } from "@/lib/woo/stores";
import { appUrl, sendEmail } from "@/lib/email";
import { billingRecipients } from "@/lib/billing";
import { usd } from "@/lib/money";

/*
 * Every new order waits for staff approval (status pending_approval). At checkout its cards
 * are only authorized, eChecks are debited (they have no authorize-only step) and each brand's
 * WooCommerce order is created as a Dealer Order, which reserves the stock.
 *
 * Approving captures the cards, then releases each brand that is paid (or on net terms) to
 * ship, exactly as checkout used to. Brands waiting on a check or an eCheck stay a Dealer Order and
 * are released later by releaseIfPaid. Rejecting is a cancel: authorizations and eChecks are
 * voided and the WooCommerce orders are cancelled, which puts the stock back.
 *
 * Card authorizations expire after about 30 days; an order left that long can only be rejected.
 */

/** Authorize.net holds an authorization this long before it expires. */
export const AUTH_EXPIRES_DAYS = 30;

const PAID = new Set(["captured", "settled", "received"]);

export async function approveOrder(orderId: string, opts: { by: string }): Promise<CancelResult> {
  const done: string[] = [];
  const problems: string[] = [];
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return { ok: false, done, problems: ["Order not found."] };
  if (order.status !== "pending_approval") return { ok: false, done, problems: [`Order #${order.number} isn't waiting for approval.`] };

  // 1. Capture every card authorization. One that fails leaves the order pending: fix it in
  //    Authorize.net and approve again (cards already captured are skipped), or reject the order.
  const ps = await db().select().from(payments).where(eq(payments.orderId, orderId));
  for (const p of ps.filter((x) => x.method === "card" && x.status === "authorized")) {
    const label = `Card ${usd(Number(p.amount) + Number(p.fee))}${p.last4 ? ` ending ${p.last4}` : ""}${p.store ? ` (${storeName(p.store)})` : ""}`;
    if (!p.transId) {
      problems.push(`${label} has no Authorize.net transaction to capture. Reject the order and ask the dealer to order again.`);
      continue;
    }
    const r = await captureAuthorized(merchantByKey(p.merchant), p.transId, Number(p.amount) + Number(p.fee));
    // A second click (or another admin) may have captured it already.
    if (r.ok || /already been captured/i.test(r.error ?? "")) {
      await db().update(payments).set({ status: "captured", error: null, updatedAt: new Date() }).where(eq(payments.id, p.id));
      p.status = "captured";
      done.push(`${label}: charged`);
    } else {
      await db().update(payments).set({ error: `Capture failed: ${r.error ?? "no reason given"}`, updatedAt: new Date() }).where(eq(payments.id, p.id));
      problems.push(
        `${label} (transaction ${p.transId}) couldn't be charged: ${r.error ?? "no reason given"}. If it's held for review, approve it in Authorize.net first. If the authorization expired, reject the order.`,
      );
    }
  }
  if (problems.length) return { ok: false, done, problems: [...problems, "The order is still pending approval."] };

  // 2. The order itself. Only one approval wins if two admins click at once.
  const invoiced = ps.some((p) => p.status === "invoiced");
  const [approved] = await db()
    .update(orders)
    .set({ status: "awaiting_payment", invoiceOpen: invoiced, approvedAt: new Date(), approvedBy: opts.by })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending_approval")))
    .returning();
  if (!approved) return { ok: problems.length === 0, done, problems: [...problems, `Order #${order.number} was already approved or cancelled.`] };
  done.push(`Order #${order.number} approved`);

  // 3. Release each brand that's paid (or on net terms); the rest wait for their payment to clear.
  const sos = await db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
  for (const so of sos) {
    if (!so.wooOrderId || !isStoreKey(so.store)) continue;
    if (!(await isHeldWooStatus(so.store, so.wooStatus))) continue;
    const mine = ps.filter((p) => p.store === so.store);
    const name = storeName(so.store);
    try {
      if (!isClear(balanceOf({ total: so.subtotal }, mine))) {
        await addOrderNote(so.store, so.wooOrderId, `Dealer portal: order approved by ${opts.by}. Do not ship until the payment clears (the portal moves it to Processing).`);
        done.push(`${name}: approved, waiting for the payment to clear`);
        continue;
      }
      const note = `Dealer portal: order approved by ${opts.by}. OK to ship.`;
      if (mine.every((p) => PAID.has(p.status) || p.status === "voided" || p.status === "superseded")) {
        await setWooOrderStatus(so.store, so.wooOrderId, "processing", note);
      } else {
        // Net terms: ship now, but don't mark it paid in WooCommerce.
        await updateWooOrderDetails(so.store, so.wooOrderId, { status: "processing" }, `${note} Dealer pays the invoice through the portal.`);
      }
      await db().update(storeOrders).set({ wooStatus: "processing", updatedAt: new Date() }).where(eq(storeOrders.id, so.id));
      done.push(`${name}: released to ship (WooCommerce #${so.wooOrderId} → Processing)`);
    } catch (err) {
      problems.push(`Couldn't update ${name}'s WooCommerce order #${so.wooOrderId}: ${err instanceof Error ? err.message : String(err)}. Set it to Processing in WooCommerce.`);
    }
  }

  // 4. The portal status, as checkout used to set it.
  const returned = ps.some((p) => p.status === "returned");
  const status = returned ? "payment_problem" : isClear(balanceOf(order, ps)) ? "processing" : "awaiting_payment";
  if (status !== "awaiting_payment") await db().update(orders).set({ status }).where(eq(orders.id, orderId));
  if (returned) problems.push("An ACH payment on this order was returned. The order is marked Payment problem.");

  // 5. Tell the dealer.
  const [dealer] = await db().select().from(users).where(eq(users.id, order.userId));
  if (dealer) {
    const charged = ps.filter((p) => p.method === "card").reduce((s, p) => s + Number(p.amount) + Number(p.fee), 0);
    await sendEmail({
      kind: "order.approved",
      to: billingRecipients(dealer),
      subject: `Order #${order.number} approved`,
      text:
        `Good news: order #${order.number} has been approved.` +
        (charged ? ` Your card has been charged ${usd(charged)}.` : "") +
        (status === "processing" ? " It's on its way to the warehouse." : " Items ship once your payment clears.") +
        (invoiced ? ` Invoice amounts can be paid on the Billing page: ${appUrl("/billing")}` : "") +
        `\n\n${appUrl(`/orders/${orderId}`)}`,
    });
  }
  return { ok: problems.length === 0, done, problems };
}

/** Reject a pending order: void what was authorized or debited, cancel the WooCommerce orders, tell the dealer. */
export async function rejectOrder(orderId: string, opts: { by: string; reason?: string }): Promise<CancelResult> {
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return { ok: false, done: [], problems: ["Order not found."] };
  if (order.status !== "pending_approval") return { ok: false, done: [], problems: [`Order #${order.number} isn't waiting for approval.`] };

  const r = await cancelPortalOrder(orderId, { by: opts.by });
  const [after] = await db().select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (after?.status !== "cancelled") return r;

  const [dealer] = await db().select().from(users).where(eq(users.id, order.userId));
  if (dealer) {
    await sendEmail({
      kind: "order.rejected",
      to: billingRecipients(dealer),
      subject: `Order #${order.number} was not approved`,
      text:
        `We weren't able to approve order #${order.number}.` +
        (opts.reason ? `\n\nReason: ${opts.reason}` : "") +
        `\n\nYou have not been charged: any card authorization or bank payment for this order has been voided. A card hold can take a few business days to drop off your statement.` +
        `\n\nQuestions? Reply to this email.\n\n${appUrl(`/orders/${orderId}`)}`,
    });
    r.done.push("Dealer emailed");
  }
  return r;
}
