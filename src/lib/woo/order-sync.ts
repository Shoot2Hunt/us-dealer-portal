import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db, orderLines, orders, payments, storeOrders, type Address, type Payment } from "@/lib/db";
import { merchantByKey, voidTransaction } from "@/lib/authnet";
import { releaseIfPaid } from "@/lib/orders";
import { balanceOf, cents } from "@/lib/invoices";
import { adminNotifyEmails, appUrl, sendEmail } from "@/lib/email";
import { storeName, type StoreKey } from "@/lib/woo/stores";
import type { WooOrder, WooOrderAddress } from "@/lib/woo/client";

/*
 * Staff edits made to a portal order in WooCommerce (Order updated webhook) are copied back to
 * the portal: items, quantities, prices, discounts, the shipping address and the PO number.
 *
 * Money follows the new total, per brand:
 *   - Before approval, a card authorization larger than the brand's new total is reduced, so
 *     approving charges only the new amount (one no longer needed at all is voided).
 *   - A check or invoice still owed is changed to the new amount.
 *   - Money already taken that is now more than the order (a captured card, an eCheck) is not
 *     refunded automatically: the admins are emailed to refund the difference.
 *   - A larger total becomes a balance due on the dealer's Billing page.
 * Shipping lines and fee lines (the card fee) on the WooCommerce order are not copied.
 */

const dollars = (c: number) => (c / 100).toFixed(2);
const TAKEN = new Set(["captured", "settled", "received", "authorized", "pending_settlement"]);
const PLACEHOLDER = new Set(["awaiting_check", "invoiced"]);

export async function syncOrderFromWoo(storeKey: StoreKey, wo: WooOrder) {
  const [so] = await db()
    .select()
    .from(storeOrders)
    .where(and(eq(storeOrders.store, storeKey), eq(storeOrders.wooOrderId, wo.id)));
  if (!so) return;
  const [order] = await db().select().from(orders).where(eq(orders.id, so.orderId));
  if (!order || ["cancelled", "failed"].includes(order.status)) return;

  const changes: string[] = [];

  // 1. Shipping address and PO number (one per portal order: the latest edit wins).
  const address = addressFrom(wo.shipping, order.shippingAddress);
  if (address && sameAddress(address, order.shippingAddress) === false) {
    await db().update(orders).set({ shippingAddress: address }).where(eq(orders.id, order.id));
    changes.push("shipping address");
  }
  const po = poFrom(wo.customer_note);
  if (po !== undefined && po !== (order.poNumber ?? null)) {
    await db().update(orders).set({ poNumber: po }).where(eq(orders.id, order.id));
    changes.push("PO number");
  }

  // 2. This brand's lines. Woo's subtotal is before discounts and total after; the unit price
  //    is rounded up to a cent and the rest counted as discount, so the line total is exact.
  if (Array.isArray(wo.line_items) && wo.line_items.every((l) => l.subtotal !== undefined && l.total !== undefined)) {
    const next = wo.line_items
      .filter((l) => l.quantity > 0)
      .map((l) => {
        const sub = cents(l.subtotal!);
        const unit = Math.ceil(sub / l.quantity);
        return {
          productId: l.product_id,
          variationId: l.variation_id || 0,
          sku: l.sku || null,
          name: l.name || `Product ${l.product_id}`,
          quantity: l.quantity,
          unitCents: unit,
          discountCents: Math.max(0, unit * l.quantity - cents(l.total!)),
        };
      });
    const current = await db()
      .select()
      .from(orderLines)
      .where(and(eq(orderLines.orderId, order.id), eq(orderLines.store, storeKey)))
      .orderBy(asc(orderLines.id));
    const key = (l: { productId: number; variationId: number; quantity: number; unitCents: number; discountCents: number }) =>
      `${l.productId}/${l.variationId}/${l.quantity}/${l.unitCents}/${l.discountCents}`;
    const before = current.map((l) => key({ ...l, unitCents: cents(l.unitPrice), discountCents: cents(l.discount) })).sort().join(",");
    const after = next.map(key).sort().join(",");
    if (before !== after) {
      await db().delete(orderLines).where(and(eq(orderLines.orderId, order.id), eq(orderLines.store, storeKey)));
      if (next.length) {
        await db()
          .insert(orderLines)
          .values(next.map((l) => ({ orderId: order.id, store: storeKey, productId: l.productId, variationId: l.variationId, sku: l.sku, name: l.name, quantity: l.quantity, unitPrice: dollars(l.unitCents), discount: dollars(l.discountCents) })));
      }
      const subtotal = next.reduce((s, l) => s + l.unitCents * l.quantity - l.discountCents, 0);
      await db().update(storeOrders).set({ subtotal: dollars(subtotal), updatedAt: new Date() }).where(eq(storeOrders.id, so.id));

      // The order's total and discount are the sum over every brand.
      const [all, sos] = await Promise.all([
        db().select().from(orderLines).where(eq(orderLines.orderId, order.id)),
        db().select().from(storeOrders).where(eq(storeOrders.orderId, order.id)),
      ]);
      const total = sos.reduce((s, x) => s + cents(x.subtotal), 0);
      const discount = all.reduce((s, l) => s + cents(l.discount), 0);
      await db().update(orders).set({ total: dollars(total), discountTotal: dollars(discount) }).where(eq(orders.id, order.id));
      changes.push(`${storeName(storeKey)} items (now ${dollars(subtotal)}, was ${so.subtotal})`);

      await adjustPayments(order.id, order.number, order.status, storeKey, subtotal);
    }
  }

  if (changes.length) console.log(`[woo ${storeKey}] order #${order.number} updated from WooCommerce #${wo.id}: ${changes.join(", ")}`);
}

/** Make this brand's payments match its new total (see the notes at the top). */
async function adjustPayments(orderId: string, number: number, status: string, storeKey: StoreKey, owedCents: number) {
  const ps = await db().select().from(payments).where(eq(payments.orderId, orderId)).orderBy(asc(payments.id));
  const problems: string[] = [];
  // Payments made before brands were paid separately can't be matched to a brand.
  if (ps.length && ps.every((p) => p.store)) {
    const mine = ps.filter((p) => p.store === storeKey);

    // Before approval: shrink card authorizations to what's now owed.
    if (status === "pending_approval") {
      const other = mine.filter((p) => TAKEN.has(p.status) && !(p.method === "card" && p.status === "authorized")).reduce((s, p) => s + cents(p.amount), 0);
      let allowance = Math.max(0, owedCents - other);
      for (const p of mine.filter((x) => x.method === "card" && x.status === "authorized")) {
        const amount = cents(p.amount);
        const keep = Math.min(amount, allowance);
        allowance -= keep;
        if (keep === amount) continue;
        if (keep > 0) {
          const fee = Math.round((keep * cents(p.fee)) / amount);
          await db().update(payments).set({ amount: dollars(keep), fee: dollars(fee), updatedAt: new Date() }).where(eq(payments.id, p.id));
          p.amount = dollars(keep);
          p.fee = dollars(fee);
        } else {
          const r = p.transId ? await voidTransaction(merchantByKey(p.merchant), p.transId) : { ok: false, error: "no transaction id" };
          if (r.ok || /already been voided/i.test(r.error ?? "")) {
            await db().update(payments).set({ status: "voided", error: "Voided: no longer needed after the order was edited in WooCommerce", updatedAt: new Date() }).where(eq(payments.id, p.id));
            p.status = "voided";
          } else {
            problems.push(`The card authorization ${p.transId ?? ""} (${dollars(amount)}) is no longer needed but couldn't be voided: ${r.error ?? "unknown error"}. Void it in Authorize.net.`);
          }
        }
      }
    }

    // A check or invoice still owed: change it to what's left.
    const takenCents = mine.filter((p) => TAKEN.has(p.status)).reduce((s, p) => s + cents(p.amount), 0);
    // An admin's balance adjustment (admin order page → Billing) still applies to the new total.
    const adjustedCents = mine.filter((p) => p.status === "adjustment").reduce((s, p) => s + cents(p.amount), 0);
    const rest = Math.max(0, owedCents - takenCents - adjustedCents);
    const placeholders = mine.filter((p) => PLACEHOLDER.has(p.status));
    for (const [i, p] of placeholders.entries()) {
      const amount = i === 0 ? rest : 0;
      if (cents(p.amount) === amount) continue;
      const set: Partial<Payment> = amount > 0 ? { amount: dollars(amount) } : { status: "superseded" };
      await db().update(payments).set({ ...set, updatedAt: new Date() }).where(eq(payments.id, p.id));
    }

    // Money already taken that is now more than this brand's total.
    if (takenCents > owedCents) {
      problems.push(`${storeName(storeKey)} has received ${dollars(takenCents)} but its order is now ${dollars(owedCents)}. Refund ${dollars(takenCents - owedCents)} to the dealer.`);
    }
  }

  // A balance now due on an order that has shipped: list it on the dealer's Billing page.
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  const fresh = await db().select().from(payments).where(eq(payments.orderId, orderId));
  if (order && order.status === "processing" && !order.invoiceOpen && balanceOf(order, fresh).balance > 0) {
    await db().update(orders).set({ invoiceOpen: true }).where(eq(orders.id, orderId));
  }
  // A smaller total may mean a brand is now paid in full (released to ship, invoice closed).
  await releaseIfPaid(orderId);

  if (problems.length) {
    await sendEmail({
      kind: "order.woo_edit",
      to: await adminNotifyEmails(),
      subject: `Action needed: order #${number} was edited in WooCommerce`,
      text: `${problems.join("\n\n")}\n\n${appUrl(`/admin/orders/${orderId}`)}`,
    });
  }
}

/** The WooCommerce shipping address in the portal's shape; null if it's empty. */
function addressFrom(s: WooOrderAddress | undefined, prev: Address): Address | null {
  if (!s?.address_1?.trim()) return null;
  const t = (v: string | undefined) => (v ?? "").trim();
  const opt = (v: string | undefined) => t(v) || undefined;
  return {
    ...prev,
    firstName: t(s.first_name),
    lastName: t(s.last_name),
    company: opt(s.company),
    address1: t(s.address_1),
    address2: opt(s.address_2),
    city: t(s.city),
    state: t(s.state).toUpperCase(),
    postcode: t(s.postcode),
    // WooCommerce's shipping phone is often left blank: keep the one the dealer gave.
    phone: opt(s.phone) ?? prev.phone,
  };
}

function sameAddress(a: Address, b: Address) {
  const f = (x: Address) => [x.firstName, x.lastName, x.company, x.address1, x.address2, x.city, x.state, x.postcode, x.phone].map((v) => (v ?? "").trim().toUpperCase()).join("|");
  return f(a) === f(b);
}

/** The portal writes the PO as "PO: 1234" in the customer note. Undefined = some other note: leave the PO alone. */
function poFrom(note: string | undefined): string | null | undefined {
  if (note === undefined) return undefined;
  const n = note.trim();
  if (!n) return null;
  const m = /^PO:\s*(.*)$/i.exec(n);
  return m ? m[1].trim().slice(0, 50) || null : undefined;
}
