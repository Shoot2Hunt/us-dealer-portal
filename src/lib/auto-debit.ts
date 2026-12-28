import "server-only";
import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, orders, payments, storeOrders, users, type Order, type SavedPaymentMethod, type User } from "@/lib/db";
import { chargeProfile, merchantForStore } from "@/lib/authnet";
import { cardFeeCents } from "@/lib/card-fee";
import { addDays, autoDebitDate, balanceOf, cents, dollars, formatDue, getInvoices, PLACEHOLDER_STATUSES, reconcilePlaceholders, todayIso, withPaymentLock, type Invoice } from "@/lib/invoices";
import { releaseIfPaid } from "@/lib/orders";
import { getPaymentSettings, type PaymentSettings } from "@/lib/portal-data";
import { defaultRows, getSavedMethods, savedMethodLabel } from "@/lib/saved-payments";
import { adminNotifyEmails, appUrl, sendEmail } from "@/lib/email";
import { autoDebitFailed, paymentReceipt } from "@/lib/email-templates";
import { billingRecipients } from "@/lib/billing";
import { reportError } from "@/lib/errors";
import { storeName } from "@/lib/woo/stores";

/*
 * Auto-debit: each unpaid net-terms invoice is charged to the card or bank account the dealer
 * saved on their Billing page, `autoDebitDaysAfterDue` days after its due date (Studio →
 * Payment settings; 2 days = the Net 30 agreement's 32 days). Runs every morning from
 * /api/cron/auto-debit. Admins set each order's amount owed and due date, skip an order, or
 * charge it right away, on the admin order page.
 *
 * A failed try (declined, nothing on file…) is retried the next morning, at most
 * AUTO_DEBIT_MAX_ATTEMPTS times; the dealer and the admins are emailed each time. Changing the
 * amount or due date starts the count again.
 */

export const AUTO_DEBIT_MAX_ATTEMPTS = 3;

export { autoDebitDate } from "@/lib/invoice-math";

/** For the admin order page: whether and when this order will be auto-debited, and what stops it. */
export type AutoDebitInfo = {
  enabled: boolean;
  terms: boolean;
  debitOn: string | null;
  paused: boolean;
  attempts: number;
  gaveUp: boolean;
  lastError: string | null;
  lastAttemptAt: Date | null;
  /** The dealer's saved method, e.g. "Visa ending 1111 (exp. 05/27)", or null. */
  savedLabel: string | null;
  /** Brands owed money that can't be auto-debited, and why. */
  blocked: string[];
};

export async function autoDebitInfo(order: Order, invoice: Invoice | null): Promise<AutoDebitInfo> {
  const [settings, saved, ps] = await Promise.all([
    getPaymentSettings(),
    // Auto-debit charges the default saved method (Account → Payments).
    getSavedMethods(order.userId).then(defaultRows),
    db().select({ method: payments.method }).from(payments).where(eq(payments.orderId, order.id)),
  ]);
  const blocked: string[] = [];
  for (const b of invoice?.brands ?? []) {
    if (!b.online) blocked.push(`${b.name} takes checks only`);
    else if (!saved.some((s) => s.merchant === b.store)) blocked.push(`no payment method on file for ${b.name}`);
  }
  if (invoice && invoice.balance > 0 && !invoice.brands.length) blocked.push("this order is from before brands were paid separately");
  return {
    enabled: settings.autoDebitEnabled,
    terms: ps.some((p) => p.method === "terms"),
    debitOn: order.dueDate ? autoDebitDate(order.dueDate, settings) : null,
    paused: order.autoDebitPaused,
    attempts: order.autoDebitAttempts,
    gaveUp: order.autoDebitAttempts >= AUTO_DEBIT_MAX_ATTEMPTS,
    lastError: order.autoDebitError,
    lastAttemptAt: order.autoDebitLastAttemptAt,
    savedLabel: savedMethodLabel(saved),
    blocked,
  };
}

// --- Setting the amount owed and the due date (admin) ---

export type InvoiceChange = {
  /** yyyy-mm-dd, or null for due on receipt. Undefined = unchanged. */
  dueDate?: string | null;
  /** New amount owed per brand (store key → cents). Brands left out are unchanged. */
  owed?: Record<string, number>;
  paused?: boolean;
};

/**
 * Change what an order still owes, when it's due, and whether it's auto-debited. The amount
 * owed is changed with an "adjustment" payment row (the order total and its items stay as
 * they are), and the order's invoice/check placeholders are resized to match, so the order
 * shows the new balance everywhere: Billing page, credit limit, auto-debit.
 */
export async function changeInvoice(orderId: string, change: InvoiceChange): Promise<{ ok: true; done: string[] } | { ok: false; error: string }> {
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  if (!order) return { ok: false, error: "Order not found." };
  if (["cancelled", "failed"].includes(order.status)) return { ok: false, error: "This order is cancelled." };
  const [ps, sos] = await Promise.all([
    db().select().from(payments).where(eq(payments.orderId, orderId)),
    db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId)),
  ]);
  const done: string[] = [];

  if (change.owed && Object.keys(change.owed).length) {
    // Orders from before per-brand payments are adjusted as a whole (store null).
    const perStore = ps.every((p) => p.store);
    const hasTerms = ps.some((p) => p.method === "terms");
    for (const [store, target] of Object.entries(change.owed)) {
      if (!Number.isSafeInteger(target) || target < 0) return { ok: false, error: "Enter an amount of $0.00 or more." };
      const so = perStore ? sos.find((s) => s.store === store) : null;
      if (perStore && !so) return { ok: false, error: "That brand isn't on this order." };
      const mine = perStore ? ps.filter((p) => p.store === store) : ps;
      const current = balanceOf({ total: so ? so.subtotal : order.total }, mine).balance;
      if (current === target) continue;
      const storeKey = perStore ? store : null;
      await db().insert(payments).values({ orderId, store: storeKey, method: hasTerms ? "terms" : "check", amount: dollars(current - target), status: "adjustment" });
      // Placeholders say what's still owed: grow the newest to the new amount (reconcile shrinks).
      const holders = mine.filter((p) => (PLACEHOLDER_STATUSES as readonly string[]).includes(p.status)).sort((a, b) => b.id - a.id);
      const held = holders.reduce((s, p) => s + cents(p.amount), 0);
      if (target > held) {
        if (holders[0]) {
          await db().update(payments).set({ amount: dollars(cents(holders[0].amount) + target - held), updatedAt: new Date() }).where(eq(payments.id, holders[0].id));
        } else {
          await db().insert(payments).values({ orderId, store: storeKey, method: hasTerms ? "terms" : "check", amount: dollars(target - held), status: hasTerms ? "invoiced" : "awaiting_check" });
        }
      }
      done.push(`${perStore ? `${storeName(store)}: a` : "A"}mount owed set to $${dollars(target)} (was $${dollars(current)}).`);
    }
    await reconcilePlaceholders(orderId);
  }

  const set: Partial<Order> = {};
  if (change.dueDate !== undefined && change.dueDate !== order.dueDate) {
    set.dueDate = change.dueDate;
    done.push(change.dueDate ? `Due date set to ${formatDue(change.dueDate)}.` : "Due date cleared (due on receipt).");
  }
  if (change.paused !== undefined && change.paused !== order.autoDebitPaused) {
    set.autoDebitPaused = change.paused;
    done.push(change.paused ? "Auto-debit is off for this order." : "Auto-debit is on for this order.");
  }
  if (done.length) {
    // A new amount or date is a fresh start for auto-debit tries.
    Object.assign(set, { autoDebitAttempts: 0, autoDebitError: null });
    // Money owed on a shipped order makes it an open invoice again (Billing page).
    const fresh = await db().select().from(payments).where(eq(payments.orderId, orderId));
    if (order.status === "processing" && balanceOf(order, fresh).balance > 0) set.invoiceOpen = true;
    await db().update(orders).set(set).where(eq(orders.id, orderId));
    await releaseIfPaid(orderId);
  }
  return { ok: true, done };
}

// --- Charging ---

export type DebitResult = {
  orderId: string;
  number: number;
  dealer: string;
  charged: { store: string; cents: number; fee: number; transId?: string }[];
  failed: string[];
};

/**
 * Auto-debit what's due. With `orderId`, only that order and right away (an admin's "Charge
 * now"): its date, the setting, a skip and the try limit don't apply, and a failure isn't
 * counted or emailed to the dealer (the admin sees it on the page).
 */
export async function runAutoDebit(opts: { orderId?: string; by?: string } = {}): Promise<{ skipped?: string; results: DebitResult[] }> {
  const settings = await getPaymentSettings();
  const now = opts.orderId !== undefined;
  if (!now && !settings.autoDebitEnabled) return { skipped: "Auto-debit is off (Settings → Payment options).", results: [] };

  const due = await db()
    .select()
    .from(orders)
    .where(
      now
        ? eq(orders.id, opts.orderId!)
        : and(
            eq(orders.invoiceOpen, true),
            eq(orders.status, "processing"),
            eq(orders.autoDebitPaused, false),
            lt(orders.autoDebitAttempts, AUTO_DEBIT_MAX_ATTEMPTS),
            // Debit day reached: due date + the days after it.
            lte(orders.dueDate, addDays(todayIso(), -settings.autoDebitDaysAfterDue)),
            // At most one try a day.
            or(isNull(orders.autoDebitLastAttemptAt), lt(orders.autoDebitLastAttemptAt, sql`now() - interval '20 hours'`)),
          ),
    )
    .limit(500);
  if (!due.length) return { results: [] };

  const dealers = await db().select().from(users).where(inArray(users.id, [...new Set(due.map((o) => o.userId))]));
  const results: DebitResult[] = [];
  for (const [userId, list] of Map.groupBy(due, (o) => o.userId)) {
    const user = dealers.find((u) => u.id === userId);
    if (!user) continue;
    // The same lock as the Billing page: never charge while the dealer is paying by hand.
    const r = await withPaymentLock(userId, async () => {
      const [{ invoices }, saved] = await Promise.all([getInvoices(userId), getSavedMethods(userId).then(defaultRows)]);
      const out: DebitResult[] = [];
      for (const order of list) {
        const inv = invoices.find((i) => i.orderId === order.id);
        // Paid meanwhile, or only clearing: nothing to take.
        if (!inv || inv.balance <= 0) continue;
        // Only net-terms invoices are auto-debited on schedule; "Charge now" works on any.
        if (!now && !inv.terms) continue;
        out.push(await debitInvoice(user, order, inv, saved, settings, now));
      }
      return out;
    });
    if (r) results.push(...r);
    else if (now) results.push({ orderId: list[0].id, number: list[0].number, dealer: user.email, charged: [], failed: ["The dealer is making a payment right now. Try again in a minute."] });
  }
  return { results };
}

async function debitInvoice(user: User, order: Order, inv: Invoice, saved: SavedPaymentMethod[], settings: PaymentSettings, now: boolean): Promise<DebitResult> {
  const result: DebitResult = { orderId: order.id, number: order.number, dealer: user.email, charged: [], failed: [] };
  if (!inv.brands.length) result.failed.push("This order is from before brands were paid separately and can't be auto-debited. Collect it by check.");
  const refId = user.id.replace(/-/g, "");
  let method: SavedPaymentMethod["method"] | null = null;
  let last4: string | null = null;

  for (const b of inv.brands) {
    const goods = cents(b.balance);
    if (goods <= 0) continue;
    const m = merchantForStore(b.store);
    const s = saved.find((x) => x.merchant === b.store);
    if (!b.online || !m) {
      result.failed.push(`${b.name} takes checks only.`);
      continue;
    }
    if (!s) {
      result.failed.push(`No payment method on file${inv.brands.length > 1 ? ` for ${b.name}` : ""}.`);
      continue;
    }
    if ((s.method === "card" && !settings.enableCard) || (s.method === "ach" && !settings.enableAch)) {
      result.failed.push(`${s.method === "card" ? "Card" : "ACH"} payments are turned off in payment settings.`);
      continue;
    }
    const fee = s.method === "card" ? cardFeeCents(goods, settings.cardFeePercent) : 0;
    const tx = await chargeProfile(
      m,
      (goods + fee) / 100,
      s,
      { invoiceNumber: `DP${inv.number}`, description: `Dealer portal auto-debit (${b.name}): order #${inv.number}` },
      refId,
    );
    if (!tx.ok) {
      result.failed.push(`${inv.brands.length > 1 ? `${b.name}: ` : ""}${s.label} was declined: ${tx.error ?? "no reason given"}.`);
      continue;
    }
    // The money is taken: recording it must not fail silently.
    try {
      await db().insert(payments).values({
        orderId: order.id, store: b.store, merchant: b.store, method: s.method, amount: dollars(goods), fee: dollars(fee),
        status: s.method === "ach" ? "pending_settlement" : tx.heldForReview ? "authorized" : "captured",
        transId: tx.transId, last4: tx.last4 ?? s.last4, error: tx.heldForReview ? "Held for review in Authorize.net" : null,
      });
    } catch (err) {
      reportError("auto-debit record", err, { orderId: order.id, transId: tx.transId });
      await sendEmail({
        kind: "autodebit.record_failed",
        to: await adminNotifyEmails(),
        subject: `Action needed: auto-debit ${tx.transId} for order #${inv.number} wasn't recorded`,
        text: `${user.company ?? user.name} (${user.email}) was charged $${dollars(goods + fee)} (${storeName(b.store)} transaction ${tx.transId}) for order #${inv.number}, but saving it failed: ${err instanceof Error ? err.message : String(err)}\n\n${appUrl(`/admin/orders/${order.id}`)}`,
      });
    }
    result.charged.push({ store: b.store, cents: goods, fee, transId: tx.transId });
    method = s.method;
    last4 = tx.last4 ?? s.last4;
  }

  if (result.charged.length) {
    await reconcilePlaceholders(order.id);
    await releaseIfPaid(order.id);
    const goods = result.charged.reduce((s, c) => s + c.cents, 0);
    const fee = result.charged.reduce((s, c) => s + c.fee, 0);
    const how = `${method === "ach" ? "ACH" : "Card"}${last4 ? ` ending ${last4}` : ""}`;
    await sendEmail({
      kind: "autodebit.receipt",
      to: billingRecipients(user),
      ...(await paymentReceipt({
        name: user.name,
        total: dollars(goods + fee),
        how,
        ach: method === "ach",
        multiBrand: result.charged.length > 1,
        lines: result.charged.map((c) => [`Order #${inv.number}, ${storeName(c.store)}`, `$${dollars(c.cents)}`]),
        fee: fee ? dollars(fee) : undefined,
        auto: true,
      })),
    });
    await sendEmail({
      kind: "autodebit.notice",
      to: await adminNotifyEmails(),
      subject: `Auto-debit $${dollars(goods + fee)} for order #${inv.number} from ${user.company ?? user.name}`,
      text: `${how}, ${result.charged.map((c) => `${storeName(c.store)} transaction ${c.transId}`).join(", ")}\n\n${appUrl(`/admin/orders/${order.id}`)}`,
    });
  }

  const attempts = result.failed.length && !now ? order.autoDebitAttempts + 1 : result.failed.length ? order.autoDebitAttempts : 0;
  await db()
    .update(orders)
    .set({ autoDebitAttempts: attempts, autoDebitLastAttemptAt: new Date(), autoDebitError: result.failed.length ? result.failed.join(" ") : null })
    .where(eq(orders.id, order.id));

  if (result.failed.length && !now) {
    const owedLeft = inv.brands.reduce((s, b) => s + cents(b.balance), 0) - result.charged.reduce((s, c) => s + c.cents, 0);
    const retries = attempts < AUTO_DEBIT_MAX_ATTEMPTS;
    await sendEmail({
      kind: "autodebit.failed",
      to: billingRecipients(user),
      ...(await autoDebitFailed({ name: user.name, number: inv.number, amount: dollars(owedLeft), reason: result.failed.join(" "), retries })),
    });
    await sendEmail({
      kind: "autodebit.failed_admin",
      to: await adminNotifyEmails(),
      subject: `Auto-debit failed for order #${inv.number} (${user.company ?? user.name})${retries ? "" : ": stopped trying"}`,
      text: `${result.failed.join("\n")}\n\nTry ${attempts} of ${AUTO_DEBIT_MAX_ATTEMPTS}.${retries ? " It's tried again tomorrow." : " No more tries: collect it another way, or change the amount or due date to start again."}\n\n${appUrl(`/admin/orders/${order.id}`)}`,
    });
  }
  return result;
}
