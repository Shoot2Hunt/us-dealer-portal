import "server-only";
import { and, asc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, loginThrottle, orders, payments, storeOrders, type Order, type Payment, type User } from "@/lib/db";
import { chargeCard, debitBank, merchantForStore, voidTransaction, type OpaqueData, type TxResult } from "@/lib/authnet";
import { cardFeeCents } from "@/lib/card-fee";
import { storeName } from "@/lib/woo/stores";
import { getPaymentSettings } from "@/lib/portal-data";
import { releaseIfPaid } from "@/lib/orders";
import { cardholderSchema } from "@/lib/cardholder";
import { adminNotifyEmails, sendEmail } from "@/lib/email";
import { paymentReceipt } from "@/lib/email-templates";
import { reportError } from "@/lib/errors";
import { billingAddressFor, billingRecipients, cardBillTo, shippingOnFile } from "@/lib/billing";

/*
 * Invoices are portal orders that still owe money:
 *   - orders placed on net terms ("Invoice me" at checkout), which ship right away, and
 *   - orders waiting for a mailed check.
 * An order's balance is its total minus every payment that has been taken or is clearing.
 * The "check" and "invoice" rows created at checkout are placeholders for what's still owed:
 * when the dealer pays online instead, they're reduced to match (marked "superseded").
 */

/** Rows that record money still owed, not money received. */
export const PLACEHOLDER_STATUSES = ["awaiting_check", "invoiced"] as const;
const PAID_STATUSES = new Set(["captured", "settled", "received"]);
/** Taken but not final yet: counted as paid toward the balance, shown as "clearing". */
const CLEARING_STATUSES = new Set(["authorized", "pending_settlement"]);

/** Due dates and "past due" are counted in the business's own time zone. */
export const BUSINESS_TZ = "America/Denver";

export const cents = (n: number | string) => Math.round(Number(n) * 100);
const dollars = (c: number) => (c / 100).toFixed(2);

/** Today as yyyy-mm-dd in the business time zone. */
export function todayIso(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const daysBetween = (fromIso: string, toIso: string) => Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 864e5);

/** e.g. "Dec 24, 2026" */
export const formatDue = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** What an order has been paid, what's still clearing, and what's left to pay (all in cents). */
export function balanceOf(order: Pick<Order, "total">, ps: Pick<Payment, "status" | "amount">[]) {
  let paid = 0;
  let clearing = 0;
  for (const p of ps) {
    if (PAID_STATUSES.has(p.status)) paid += cents(p.amount);
    else if (CLEARING_STATUSES.has(p.status)) clearing += cents(p.amount);
  }
  const invoiced = ps.filter((p) => p.status === "invoiced").reduce((s, p) => s + cents(p.amount), 0);
  return { paid, clearing, balance: Math.max(0, cents(order.total) - paid - clearing), invoiced };
}

export type Invoice = {
  orderId: string;
  number: number;
  poNumber: string | null;
  orderedOn: string;
  dueDate: string;
  /** True when placed on net terms (the goods ship before payment). */
  terms: boolean;
  total: number;
  paid: number;
  clearing: number;
  balance: number;
  /** Days past the due date; 0 when not past due. */
  daysPastDue: number;
  /** Days until due; negative once past due. */
  daysUntilDue: number;
  /**
   * What's owed to each brand. Each brand is paid on its own; `online` = it takes card/ACH
   * (its own Authorize.net account), otherwise only a check pays it.
   */
  brands: { store: string; name: string; balance: number; online: boolean }[];
  /** The part of `balance` that can be paid online now (owed to brands that take card/ACH). */
  onlineBalance: number;
};

export type InvoiceSummary = {
  invoices: Invoice[];
  pastDue: number;
  current: number;
  clearing: number;
  total: number;
};

/** Every order of this dealer's that still owes money or has a payment clearing, oldest due first. */
export async function getInvoices(userId: string): Promise<InvoiceSummary> {
  const os = await db()
    .select()
    .from(orders)
    .where(and(eq(orders.userId, userId), or(eq(orders.invoiceOpen, true), inArray(orders.status, ["awaiting_payment", "payment_problem"]))))
    .orderBy(asc(orders.createdAt))
    .limit(500);
  const ids = os.map((o) => o.id);
  const [ps, sos] = ids.length
    ? await Promise.all([db().select().from(payments).where(inArray(payments.orderId, ids)), db().select().from(storeOrders).where(inArray(storeOrders.orderId, ids))])
    : [[], []];
  const byOrder = Map.groupBy(ps, (p) => p.orderId);
  const storesOf = Map.groupBy(sos, (so) => so.orderId);
  const today = todayIso();

  const invoices: Invoice[] = [];
  for (const o of os) {
    const mine = byOrder.get(o.id) ?? [];
    const b = balanceOf(o, mine);
    if (b.balance <= 0 && b.clearing <= 0) continue;
    const orderedOn = todayIso(o.createdAt);
    const dueDate = o.dueDate ?? orderedOn;
    const until = daysBetween(today, dueDate);
    const brands = brandBalances(b.balance, storesOf.get(o.id) ?? [], mine);
    invoices.push({
      orderId: o.id,
      number: o.number,
      poNumber: o.poNumber,
      orderedOn,
      dueDate,
      terms: mine.some((p) => p.method === "terms"),
      total: cents(o.total) / 100,
      paid: b.paid / 100,
      clearing: b.clearing / 100,
      balance: b.balance / 100,
      daysPastDue: b.balance > 0 && until < 0 ? -until : 0,
      daysUntilDue: until,
      brands,
      onlineBalance: Math.min(b.balance, brands.filter((x) => x.online).reduce((sum, x) => sum + cents(x.balance), 0)) / 100,
    });
  }
  invoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number - b.number);
  const sumOf = (list: Invoice[], f: (i: Invoice) => number) => Math.round(list.reduce((s, i) => s + cents(f(i)), 0)) / 100;
  return {
    invoices,
    pastDue: sumOf(invoices.filter((i) => i.daysPastDue > 0), (i) => i.balance),
    current: sumOf(invoices.filter((i) => i.daysPastDue === 0), (i) => i.balance),
    clearing: sumOf(invoices, (i) => i.clearing),
    total: sumOf(invoices, (i) => i.balance),
  };
}

/**
 * What each brand on an order is still owed: its share of the order minus payments made to it.
 * Orders paid before per-brand payments (payments without a store) can't be split by brand, so
 * they show no brands and can only be paid by check.
 */
function brandBalances(orderBalanceCents: number, sos: { store: string; subtotal: string }[], ps: Payment[]): Invoice["brands"] {
  if (orderBalanceCents <= 0 || ps.some((p) => !p.store)) return [];
  return sos
    .map((so) => {
      const owed = balanceOf({ total: so.subtotal }, ps.filter((p) => p.store === so.store)).balance;
      return { store: so.store, name: storeName(so.store), balance: owed / 100, online: Boolean(merchantForStore(so.store)) };
    })
    .filter((x) => x.balance > 0);
}

export type TermsStatus =
  | { approved: false }
  | { approved: true; days: number; dueDate: string; available: boolean; reason?: string; creditLimit: number | null; owed: number };

/** Whether the dealer can choose "Invoice me" at checkout right now, and why not. */
export async function getTermsStatus(user: User, enabled: boolean): Promise<TermsStatus> {
  if (!enabled || user.paymentTermsDays === null) return { approved: false };
  const [s, pending] = await Promise.all([
    getInvoices(user.id),
    // Orders waiting for approval aren't on the Billing page yet, but their invoice amounts still use up credit.
    db()
      .select({ amount: payments.amount })
      .from(payments)
      .innerJoin(orders, eq(orders.id, payments.orderId))
      .where(and(eq(orders.userId, user.id), eq(orders.status, "pending_approval"), eq(payments.status, "invoiced"))),
  ]);
  const owed = (s.invoices.filter((i) => i.terms).reduce((sum, i) => sum + cents(i.balance), 0) + pending.reduce((sum, p) => sum + cents(p.amount), 0)) / 100;
  const creditLimit = user.creditLimit === null ? null : Number(user.creditLimit);
  const base = { approved: true as const, days: user.paymentTermsDays, dueDate: addDays(todayIso(), user.paymentTermsDays), creditLimit, owed };
  if (s.pastDue > 0) {
    return { ...base, available: false, reason: `You have $${s.pastDue.toFixed(2)} past due. Pay it on the Billing page to order on terms again.` };
  }
  if (creditLimit !== null && owed >= creditLimit) {
    return { ...base, available: false, reason: `You've reached your $${creditLimit.toFixed(2)} credit limit. Pay open invoices on the Billing page to order on terms again.` };
  }
  return { ...base, available: true };
}

/**
 * After money comes in, shrink the order's check/invoice placeholders so together they
 * equal what's still owed. Newest placeholders shrink first. A partly-covered placeholder
 * is split into the paid part ("superseded") and what's still owed, so amounts still add up.
 */
export async function reconcilePlaceholders(orderId: string) {
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return;
  const [ps, sos] = await Promise.all([
    db().select().from(payments).where(eq(payments.orderId, orderId)),
    db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId)),
  ]);
  const holders = ps.filter((p) => (PLACEHOLDER_STATUSES as readonly string[]).includes(p.status));
  // Each brand is paid separately, so its placeholders shrink against what that brand is owed.
  // Placeholders from before per-brand payments (no store) shrink against the whole order.
  for (const [store, group] of Map.groupBy(holders, (h) => h.store)) {
    const so = store ? sos.find((x) => x.store === store) : null;
    const { balance } = store && so ? balanceOf({ total: so.subtotal }, ps.filter((p) => p.store === store)) : balanceOf(order, ps);
    await shrinkPlaceholders(orderId, group, balance);
  }
}

/** Newest placeholders shrink first. A partly-covered one is split into "superseded" and still-owed parts. */
async function shrinkPlaceholders(orderId: string, holders: Payment[], balanceCents: number) {
  const sorted = [...holders].sort((a, b) => b.id - a.id);
  let excess = sorted.reduce((s, p) => s + cents(p.amount), 0) - balanceCents;
  for (const h of sorted) {
    if (excess <= 0) break;
    const amount = cents(h.amount);
    if (amount <= excess) {
      await db().update(payments).set({ status: "superseded", updatedAt: new Date() }).where(eq(payments.id, h.id));
      excess -= amount;
    } else {
      await db().update(payments).set({ amount: dollars(amount - excess), updatedAt: new Date() }).where(eq(payments.id, h.id));
      await db().insert(payments).values({ orderId, store: h.store, method: h.method, amount: dollars(excess), status: "superseded" });
      excess = 0;
    }
  }
}

// --- Paying invoices from the Billing page ---

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const payInvoicesSchema = z.object({
  /** Orders to pay, in any order: the money goes to the oldest due date first. */
  orderIds: z.array(z.string().regex(UUID)).min(1).max(200),
  amount: z.number().positive().max(10_000_000),
  method: z.enum(["card", "ach"]),
  /** One token per brand being paid, made for that brand's own Authorize.net account. */
  tokens: z.record(z.string().max(40), z.object({ dataDescriptor: z.string().max(100), dataValue: z.string().max(4000) })),
  /** Card payments: the name on the card and its address. */
  cardholder: cardholderSchema.optional(),
});
export type PayInvoicesInput = z.infer<typeof payInvoicesSchema>;
export type PayInvoicesResult = { ok: true; amount: number; fee: number; clearing: boolean; orders: number[] } | { ok: false; error: string };

/** One payment at a time per dealer, so a double-click can't charge twice. */
async function withPaymentLock<T>(userId: string, fn: () => Promise<T>): Promise<T | null> {
  const key = `lock:invoice-pay:${userId}`;
  const [got] = await db()
    .insert(loginThrottle)
    .values({ key, failures: 0, firstFailureAt: new Date() })
    .onConflictDoUpdate({
      target: loginThrottle.key,
      set: { firstFailureAt: new Date() },
      // A lock left behind by a crashed request expires after 2 minutes.
      setWhere: lt(loginThrottle.firstFailureAt, sql`now() - interval '2 minutes'`),
    })
    .returning({ key: loginThrottle.key });
  if (!got) return null;
  try {
    return await fn();
  } finally {
    await db().delete(loginThrottle).where(eq(loginThrottle.key, key)).catch(() => {});
  }
}

export async function payInvoices(user: User, input: PayInvoicesInput): Promise<PayInvoicesResult> {
  const settings = await getPaymentSettings();
  if (input.method === "card" && !settings.enableCard) return { ok: false, error: "Card payments are turned off." };
  if (input.method === "ach" && !settings.enableAch) return { ok: false, error: "ACH payments are turned off." };
  if (input.method === "card" && !input.cardholder) return { ok: false, error: "Enter the name on the card and the card's address." };

  const result = await withPaymentLock(user.id, async (): Promise<PayInvoicesResult> => {
    // Balances are worked out again here: the page the dealer paid from may be out of date.
    const { invoices } = await getInvoices(user.id);
    const wanted = new Set(input.orderIds);
    const selected = invoices.filter((i) => wanted.has(i.orderId) && i.onlineBalance > 0);
    if (!selected.length) {
      return invoices.some((i) => wanted.has(i.orderId) && i.balance > 0)
        ? { ok: false, error: "What's owed on those invoices goes to brands that take checks only. Pay it by check." }
        : { ok: false, error: "Those invoices are already paid or have a payment clearing. Refresh the page." };
    }
    const payableCents = selected.reduce((s, i) => s + cents(i.onlineBalance), 0);
    const amountCents = cents(input.amount);
    if (amountCents > payableCents) {
      const offline = selected.reduce((s, i) => s + cents(i.balance) - cents(i.onlineBalance), 0);
      return { ok: false, error: `That's more than the $${dollars(payableCents)} you can pay online on the selected invoices.${offline > 0 ? ` The other $${dollars(offline)} is owed to brands that take checks only.` : ""}` };
    }
    if (amountCents < 100 && amountCents !== payableCents) return { ok: false, error: "The smallest partial payment is $1.00." };

    // Oldest due date first, and within an invoice brand by brand; the last one reached may be
    // paid in part. Only brands with their own Authorize.net account can be paid online.
    const allocations: { invoice: Invoice; store: string; cents: number }[] = [];
    let left = amountCents;
    for (const inv of selected) {
      for (const b of inv.brands.filter((x) => x.online)) {
        if (left <= 0) break;
        const c = Math.min(left, cents(b.balance));
        if (c > 0) allocations.push({ invoice: inv, store: b.store, cents: c });
        left -= c;
      }
    }
    if (left > 0) return { ok: false, error: "Those balances changed. Refresh the page and try again." };

    // One transaction per brand, each in that brand's own account, card fee on top.
    const byStore = [...Map.groupBy(allocations, (a) => a.store)].map(([store, list]) => {
      const goods = list.reduce((s, a) => s + a.cents, 0);
      return { store, list, goods, fee: input.method === "card" ? cardFeeCents(goods, settings.cardFeePercent) : 0, merchant: merchantForStore(store) };
    });
    for (const g of byStore) {
      if (!g.merchant) return { ok: false, error: `${storeName(g.store)} doesn't take online payments right now. Refresh the page.` };
      if (!input.tokens[g.store]) return { ok: false, error: "Payment details are missing. Refresh the page and try again." };
    }

    const numbers = [...new Set(allocations.map((a) => a.invoice.number))];
    const baseCtx = {
      invoiceNumber: numbers.length === 1 ? `DP${numbers[0]}` : `DPPAY${Date.now().toString(36).toUpperCase()}`,
      email: user.billingEmail ?? user.email,
      billTo: input.method === "card" ? cardBillTo(user, input.cardholder) : billingAddressFor(user),
      shipTo: shippingOnFile(user),
    };
    const refId = user.id.replace(/-/g, "");
    const taken: { g: (typeof byStore)[number]; tx: TxResult }[] = [];
    for (const g of byStore) {
      const ctx = { ...baseCtx, description: `Dealer portal invoice payment (${storeName(g.store)}): ${[...new Set(g.list.map((a) => `#${a.invoice.number}`))].join(", ")}` };
      const token = input.tokens[g.store] as OpaqueData;
      const charge = (g.goods + g.fee) / 100;
      const tx = input.method === "card" ? await chargeCard(g.merchant!, charge, token, ctx, refId) : await debitBank(g.merchant!, charge, token, ctx, refId);
      if (!tx.ok) {
        // Undo what was already taken for other brands, so the dealer isn't charged in part.
        for (const t of taken) if (t.tx.transId) await voidTransaction(t.g.merchant!, t.tx.transId);
        return { ok: false, error: `${input.method === "card" ? "Card" : "Bank payment"} declined for ${storeName(g.store)}: ${tx.error ?? "no reason given"}. You have not been charged.` };
      }
      taken.push({ g, tx });
    }

    // The money is taken. Anything failing from here on must reach an admin, not the dealer.
    const feeCents = byStore.reduce((s, g) => s + g.fee, 0);
    const anyClearing = input.method === "ach" || taken.some((t) => t.tx.heldForReview);
    try {
      await db().insert(payments).values(
        taken.flatMap(({ g, tx }) =>
          g.list.map((a, i) => ({
            orderId: a.invoice.orderId, store: g.store, merchant: g.store, method: input.method, amount: dollars(a.cents),
            // The brand's whole card fee is recorded once, on its first row.
            fee: dollars(i === 0 ? g.fee : 0),
            status: input.method === "ach" ? ("pending_settlement" as const) : tx.heldForReview ? ("authorized" as const) : ("captured" as const),
            transId: tx.transId, last4: tx.last4, error: tx.heldForReview ? "Held for review in Authorize.net" : null,
          })),
        ),
      );
      for (const orderId of new Set(allocations.map((a) => a.invoice.orderId))) {
        await reconcilePlaceholders(orderId);
        await releaseIfPaid(orderId);
      }
    } catch (err) {
      reportError("invoice payment record", err, { transIds: taken.map((t) => t.tx.transId), userId: user.id });
      await sendEmail({
        kind: "invoice.record_failed",
        to: await adminNotifyEmails(),
        subject: `Action needed: invoice payment ${taken.map((t) => t.tx.transId).join(", ")} wasn't recorded`,
        text: `${user.company ?? user.name} (${user.email}) paid $${dollars(amountCents + feeCents)} by ${input.method} (Authorize.net ${taken.map((t) => `${storeName(t.g.store)} transaction ${t.tx.transId}`).join(", ")}) toward orders ${numbers.map((n) => `#${n}`).join(", ")}, but saving it failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    const lines = allocations
      .map((a) => `  Order #${a.invoice.number}, ${storeName(a.store)}: $${dollars(a.cents)}`)
      .join("\n");
    const last4 = taken.find((t) => t.tx.last4)?.tx.last4;
    const how = `${input.method === "card" ? "Card" : "ACH"}${last4 ? ` ending ${last4}` : ""}`;
    const feeLine = feeCents ? `\n  Card processing fee: $${dollars(feeCents)}` : "";
    await sendEmail({
      kind: "invoice.receipt",
      // The dealer and their billing email (accounts payable), if they set one.
      to: billingRecipients(user),
      ...(await paymentReceipt({
        name: user.name,
        total: dollars(amountCents + feeCents),
        how,
        ach: input.method === "ach",
        multiBrand: byStore.length > 1,
        lines: allocations.map((a) => [`Order #${a.invoice.number}, ${storeName(a.store)}`, `$${dollars(a.cents)}`]),
        fee: feeCents ? dollars(feeCents) : undefined,
      })),
    });
    await sendEmail({
      kind: "invoice.payment_notice",
      to: await adminNotifyEmails(),
      subject: `Invoice payment $${dollars(amountCents + feeCents)} from ${user.company ?? user.name}`,
      text: `${how}, ${taken.map((t) => `${storeName(t.g.store)} transaction ${t.tx.transId}`).join(", ")}\n\n${lines}${feeLine}`,
    });
    return { ok: true, amount: amountCents / 100, fee: feeCents / 100, clearing: anyClearing, orders: numbers };
  });
  return result ?? { ok: false, error: "A payment is already being processed. Wait a moment, then refresh the page." };
}
