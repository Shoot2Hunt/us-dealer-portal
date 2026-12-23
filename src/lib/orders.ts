import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { phoneField } from "@/lib/phone";
import { cardholderSchema } from "@/lib/cardholder";
import {
  db,
  inventory,
  orderLines,
  orders,
  payments,
  storeOrders,
  users,
  type Address,
  type User,
} from "@/lib/db";
import { authorizeCard, authorizeProfile, chargeProfile, debitBank, merchantByKey, merchantForStore, voidTransaction, type Merchant, type OpaqueData, type SavedProfile } from "@/lib/authnet";
import { getSavedGroups } from "@/lib/saved-payments";
import { cardFeeCents, feeLabel } from "@/lib/card-fee";
import { licenseProblems } from "@/lib/auth/session";
import { isPendingDealer } from "@/lib/auth/roles";
import { loadCatalogContext, shippingBlock, toCatalogItem } from "@/lib/catalog";
import { getPaymentSettings } from "@/lib/portal-data";
import { refreshProduct } from "@/lib/woo/sync";
import { createWooOrder, isHeldWooStatus, setWooOrderStatus } from "@/lib/woo/orders";
import { evaluateDiscount } from "@/lib/discounts";
import { isStoreKey, storeName, STORES, type StoreKey } from "@/lib/woo/stores";
import { adminNotifyEmails, appUrl, sendEmail } from "@/lib/email";
import { orderReceived } from "@/lib/email-templates";
import { addDays, balanceOf, formatDue, getTermsStatus, todayIso } from "@/lib/invoices";
import { billingAddressFor, billingRecipients, cardBillTo } from "@/lib/billing";
import { hasSignedNet30, NET30_AGREEMENT_VERSION, NET30_DAYS, parseNet30Signature } from "@/lib/payment-terms";

// Every field has an upper bound: these values go to WooCommerce and into emails.
export const addressSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  company: z.string().trim().max(120).optional(),
  address1: z.string().trim().min(1).max(120),
  address2: z.string().trim().max(120).optional(),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, "Use the 2-letter state code"),
  postcode: z.string().trim().regex(/^[0-9]{5}(-[0-9]{4})?$/, "Enter a 5-digit ZIP code"),
  phone: phoneField,
});

const opaque = z.object({ dataDescriptor: z.string().max(100), dataValue: z.string().max(4000) });

export const checkoutSchema = z.object({
  // Bounded so totals stay well inside safe integer cents.
  lines: z.array(z.object({ id: z.number().int().positive(), quantity: z.number().int().min(1).max(10_000) })).min(1).max(200),
  shipping: addressSchema,
  poNumber: z.string().trim().max(50).optional(),
  /** Save this order's ship-to as the dealer's shipping address, so the next checkout is filled in. */
  saveAddress: z.boolean().optional().default(false),
  /** Ticked "Allow multiple shipments" (and agreed to per-shipment auto-debit). Default: ship in full. */
  allowMultipleShipments: z.boolean().optional().default(false),
  notes: z.string().trim().max(1000).optional(),
  /** One discount code per order (Studio → Discount codes). */
  discountCode: z.string().trim().max(30).optional(),
  /**
   * How each brand in the cart is paid: exactly one entry per brand. Each brand has its own
   * Authorize.net account, so a card or bank token is made for that brand's account. The
   * amounts are worked out on the server.
   */
  payments: z
    .array(
      z.object({
        store: z.string().max(40),
        /** "saved": the card or bank account on file (Account → Saved card), for this brand's account. */
        method: z.enum(["card", "ach", "check", "terms", "saved"]),
        token: opaque.optional(),
        /** "saved": which saved method (Account → Payments). Left out: the default one. */
        savedId: z.string().max(64).optional(),
        /** Card payments: the name on the card and its address. */
        cardholder: cardholderSchema.optional(),
      }),
    )
    .min(1)
    .max(STORES.length),
  /**
   * Signing the Net 30 agreement, sent when paying on terms without having signed the current
   * version (hasSignedNet30). Checked by parseNet30Signature.
   */
  net30Agreement: z.object({ agree: z.literal(true), name: z.string().max(200), title: z.string().max(200) }).optional(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
/** How a brand was actually paid: "saved" becomes the saved method's card or ach. */
type Method = Exclude<CheckoutInput["payments"][number]["method"], "saved">;
export type CheckoutResult = { ok: true; orderId: string } | { ok: false; error: string };

const cents = (n: number) => Math.round(n * 100);
const dollars = (c: number) => (c / 100).toFixed(2);

export async function placeOrder(user: User, input: CheckoutInput): Promise<CheckoutResult> {
  const problems = licenseProblems(user);
  if (problems.length) return { ok: false, error: problems.join(" ") };

  // 1. Re-check stock live against each store before taking money.
  const ids = input.lines.map((l) => l.id);
  const before = await db().select().from(inventory).where(inArray(inventory.id, ids));
  if (before.length !== new Set(ids).size) return { ok: false, error: "Some items are no longer available. Refresh your cart." };
  const products = new Map(before.map((r) => [`${r.store}:${r.productId}`, r]));
  // All at once: one at a time, a big cart waited on each product's round trip in turn.
  await Promise.all([...products.values()].map((r) => (isStoreKey(r.store) ? refreshProduct(r.store, r.productId) : null)));
  const rows = await db().select().from(inventory).where(inArray(inventory.id, ids));
  // Includes the dealer's volume tier, so checkout charges exactly what the inventory page showed.
  const ctx = await loadCatalogContext(user);

  // 2. Price and validate every line.
  type Line = { store: StoreKey; productId: number; variationId: number; sku: string | null; name: string; categories: string[]; quantity: number; unitCents: number; discountCents: number };
  const lines: Line[] = [];
  for (const l of input.lines) {
    const row = rows.find((r) => r.id === l.id);
    // Rows are keyed by product+variation, so a re-synced item keeps its id.
    if (!row || !isStoreKey(row.store)) return { ok: false, error: "An item in your cart was removed from the store." };
    const item = toCatalogItem(row, user, ctx);
    if (!item) return { ok: false, error: "An item in your cart is no longer offered to dealers." };
    if (user.allowedBrands?.length && !user.allowedBrands.includes(item.store)) return { ok: false, error: `${item.name} isn't available on your account.` };
    if (item.restriction) return { ok: false, error: `${item.name}: ${item.restriction}.` };
    if (item.dealerPrice === null) return { ok: false, error: `${item.name} has no dealer price yet.` };
    if (l.quantity < item.minQuantity) return { ok: false, error: `${item.name} has a minimum of ${item.minQuantity}.` };
    if (!item.inStock) return { ok: false, error: `${item.name} just sold out.` };
    if (item.stockQuantity !== null && item.stockStatus !== "onbackorder" && l.quantity > item.stockQuantity) {
      return { ok: false, error: `Only ${item.stockQuantity} of ${item.name} left.` };
    }
    const blocked = shippingBlock(item, input.shipping.state, ctx);
    if (blocked) return { ok: false, error: blocked };
    lines.push({ store: row.store, productId: row.productId, variationId: row.variationId, sku: row.sku, name: row.name, categories: row.categories, quantity: l.quantity, unitCents: cents(item.dealerPrice), discountCents: 0 });
  }
  const subtotalCents = lines.reduce((s, l) => s + l.unitCents * l.quantity, 0);

  // Discount code: checked again here (the checkout preview is only a preview) and spread
  // across the qualifying lines, so each brand's WooCommerce order matches what was charged.
  let discount: { code: string; cents: number } | null = null;
  if (input.discountCode) {
    const r = await evaluateDiscount(input.discountCode, user, lines.map((l, key) => ({ ...l, key })));
    if (!r.ok) return { ok: false, error: `Discount code: ${r.error}` };
    lines.forEach((l, key) => (l.discountCents = r.perLine.get(key) ?? 0));
    discount = { code: r.code, cents: r.discountCents };
  }
  const totalCents = subtotalCents - (discount?.cents ?? 0);

  // 3. Each brand is paid on its own, through its own Authorize.net account
  //    (src/lib/authnet.ts). Amounts come from the server, never from the browser.
  const settings = await getPaymentSettings();
  const byStore = Map.groupBy(lines, (l) => l.store);
  const plan = new Map(input.payments.map((p) => [p.store, p]));
  if (plan.size !== input.payments.length || plan.size !== byStore.size || [...byStore.keys()].some((s) => !plan.has(s))) {
    return { ok: false, error: "Choose how to pay for each brand in your order. Refresh the page and try again." };
  }
  if (!settings.allowSplit && new Set(input.payments.map((p) => p.method)).size > 1) {
    return { ok: false, error: "Use one payment method for the whole order." };
  }

  type Part = {
    store: StoreKey; method: Method; cents: number; feeCents: number; token?: OpaqueData; cardholder?: CheckoutInput["payments"][number]["cardholder"]; merchant: Merchant | null;
    /** Paying with the saved card or bank account: its Authorize.net profile instead of a token. */
    profile?: SavedProfile & { last4: string | null };
  };
  const parts: Part[] = [];
  const saved = input.payments.some((p) => p.method === "saved") ? await getSavedGroups(user.id) : [];
  for (const [store, storeLines] of byStore) {
    const p = plan.get(store)!;
    const name = storeName(store);
    const merchant = merchantForStore(store);
    // What this brand is owed: its lines after their share of any discount code.
    const amount = storeLines.reduce((s, l) => s + l.unitCents * l.quantity - l.discountCents, 0);
    if (p.method === "saved") {
      // Saved once per brand account; a method saved in one brand's account can't pay another.
      const savedId = p.savedId;
      const group = saved.find((g) => (savedId ? g.id === savedId : g.isDefault));
      const s = group?.rows.find((r) => r.merchant === store);
      if (!s || !merchant) return { ok: false, error: `Your saved payment method can't be used for ${name}. Choose another payment method.` };
      if (s.method !== "card" && s.method !== "ach") return { ok: false, error: "Your saved payment method can't be used here. Choose another payment method." };
      if (s.method === "card" && !settings.enableCard) return { ok: false, error: "Card payments are turned off." };
      if (s.method === "ach" && !settings.enableAch) return { ok: false, error: "ACH payments are turned off." };
      parts.push({
        store, method: s.method, cents: amount, feeCents: s.method === "card" ? cardFeeCents(amount, settings.cardFeePercent) : 0, merchant,
        profile: { customerProfileId: s.customerProfileId, paymentProfileId: s.paymentProfileId, last4: s.last4 },
      });
      continue;
    }
    if (p.method === "card" || p.method === "ach") {
      if (!merchant) return { ok: false, error: `${name} doesn't take card or bank payments yet. Pay for its items by check or invoice.` };
      if (p.method === "card" && !settings.enableCard) return { ok: false, error: "Card payments are turned off." };
      if (p.method === "ach" && !settings.enableAch) return { ok: false, error: "ACH payments are turned off." };
      if (p.method === "card" && !p.cardholder) return { ok: false, error: "Enter the name on the card and the card's address." };
      if (!p.token) return { ok: false, error: "Payment details are missing." };
    }
    if (p.method === "check" && !settings.enableCheck) return { ok: false, error: "Check payments are turned off." };
    parts.push({
      store,
      method: p.method,
      cents: amount,
      feeCents: p.method === "card" ? cardFeeCents(amount, settings.cardFeePercent) : 0,
      token: p.token as OpaqueData | undefined,
      cardholder: p.cardholder,
      merchant,
    });
  }

  const termsCents = parts.filter((p) => p.method === "terms").reduce((s, p) => s + p.cents, 0);
  const terms = parts.some((p) => p.method === "terms") ? await getTermsStatus(user, settings.enableTerms) : null;
  if (terms) {
    if (!terms.approved) return { ok: false, error: "Your account isn't set up for invoicing. Choose another payment method." };
    if (!terms.available) return { ok: false, error: terms.reason ?? "Invoicing isn't available on your account right now." };
    if (terms.creditLimit !== null && cents(terms.owed) + termsCents > cents(terms.creditLimit)) {
      return { ok: false, error: `That would put you over your $${terms.creditLimit.toFixed(2)} credit limit ($${terms.owed.toFixed(2)} already owed). Pay part by card, ACH or check.` };
    }
    // No order on terms without a signed Net 30 agreement (the current version). A dealer given
    // terms in Admin → Dealers without signing at signup signs it here, at their first terms order.
    if (!hasSignedNet30(user)) {
      if (!input.net30Agreement) return { ok: false, error: `Sign the Net ${NET30_DAYS} Dealer Credit Terms Agreement to pay on terms. Refresh the page if you don't see it.` };
      const s = parseNet30Signature(input.net30Agreement.name, input.net30Agreement.title);
      if ("error" in s) return { ok: false, error: s.error };
      // Kept even if the order itself fails below: the agreement stands on its own.
      await db()
        .update(users)
        .set({ net30SignedName: s.name, net30SignerTitle: s.title, net30AgreementVersion: NET30_AGREEMENT_VERSION, net30SignedAt: new Date() })
        .where(eq(users.id, user.id));
    }
  }
  const feeTotalCents = parts.reduce((s, p) => s + p.feeCents, 0);

  // 4. Create the portal order, pending approval: staff approve it at Admin → Order approvals
  //    (src/lib/approve-order.ts), which captures the cards. Anything left unpaid (terms or a
  //    mailed check) gets a due date and shows on the dealer's Billing page once approved. The
  //    order total is the goods; card fees are on the payments.
  const address: Address = input.shipping;
  const dueDate = terms?.approved ? terms.dueDate : parts.some((p) => p.method === "check") ? addDays(todayIso(), settings.checkDueDays) : null;
  const [order] = await db()
    .insert(orders)
    .values({
      userId: user.id, status: "pending_approval", total: dollars(totalCents), shippingAddress: address, poNumber: input.poNumber, notes: input.notes,
      discountCode: discount?.code ?? null, discountTotal: dollars(discount?.cents ?? 0), dueDate, allowMultipleShipments: input.allowMultipleShipments,
    })
    .returning();
  await db().insert(orderLines).values(
    lines.map((l) => ({ orderId: order.id, store: l.store, productId: l.productId, variationId: l.variationId, sku: l.sku, name: l.name, quantity: l.quantity, unitPrice: dollars(l.unitCents), discount: dollars(l.discountCents) })),
  );

  // 5. Hold payment. Cards are only authorized: the funds are held but not charged until staff
  //    approve the order, which captures them (a reject voids them). eCheck has no
  //    authorize-only step, so ACH is debited now and voided if the order is rejected. Cards go
  //    first so a declined eCheck can still roll everything back before anything is taken.
  const txCtx = (store: StoreKey) => ({
    invoiceNumber: `DP${order.number}`,
    description: `Dealer portal order #${order.number} (${storeName(store)})`,
    email: user.billingEmail ?? user.email,
    billTo: billingAddressFor(user),
    shipTo: address,
  });
  type Done = { store: StoreKey; merchant: string | null; method: Method; cents: number; feeCents: number; transId?: string; last4?: string; status: (typeof payments.$inferInsert)["status"]; error?: string };
  const done: Done[] = [];
  const row = (d: Done) => ({
    orderId: order.id, store: d.store, merchant: d.merchant, method: d.method, amount: dollars(d.cents), fee: dollars(d.feeCents),
    status: d.status, transId: d.transId, last4: d.last4, error: d.error,
  });
  const rollback = async () => {
    // Void works on anything not yet settled, including captured cards.
    for (const d of done) if (d.transId && ["authorized", "captured", "pending_settlement"].includes(d.status)) await voidTransaction(merchantByKey(d.merchant), d.transId);
  };
  const fail = async (error: string, declined: Done) => {
    await rollback();
    await db().insert(payments).values([...done.map((d) => ({ ...d, status: d.transId ? ("voided" as const) : d.status })), declined].map(row));
    await db().update(orders).set({ status: "failed" }).where(eq(orders.id, order.id));
    return { ok: false as const, error };
  };
  const refId = order.id.replace(/-/g, "");
  // A brand whose items were fully discounted owes nothing: no transaction to make.
  const owing = parts.filter((p) => p.cents > 0);

  for (const p of owing.filter((x) => x.method === "card")) {
    const charge = (p.cents + p.feeCents) / 100;
    const r = p.profile
      ? await authorizeProfile(p.merchant!, charge, p.profile, txCtx(p.store), refId)
      : await authorizeCard(p.merchant!, charge, p.token!, { ...txCtx(p.store), billTo: cardBillTo(user, p.cardholder) }, refId);
    const base = { store: p.store, merchant: p.store, method: "card" as const, cents: p.cents, feeCents: p.feeCents };
    if (!r.ok) return fail(`${p.profile ? "Your saved card was" : "Card"} declined for ${storeName(p.store)}: ${r.error}`, { ...base, status: "declined", transId: r.transId, error: r.error });
    done.push({ ...base, transId: r.transId, last4: r.last4 ?? p.profile?.last4 ?? undefined, status: "authorized", error: r.heldForReview ? "Held for review in Authorize.net" : undefined });
  }
  for (const p of owing.filter((x) => x.method === "ach")) {
    const r = p.profile
      ? await chargeProfile(p.merchant!, p.cents / 100, p.profile, txCtx(p.store), refId)
      : await debitBank(p.merchant!, p.cents / 100, p.token!, txCtx(p.store), refId);
    const base = { store: p.store, merchant: p.store, method: "ach" as const, cents: p.cents, feeCents: 0 };
    if (!r.ok) return fail(`${p.profile ? "Your saved bank account was" : "Bank payment"} declined for ${storeName(p.store)}: ${r.error}`, { ...base, status: "declined", transId: r.transId, error: r.error });
    done.push({ ...base, transId: r.transId, last4: r.last4 ?? p.profile?.last4 ?? undefined, status: "pending_settlement" });
  }
  for (const p of owing.filter((x) => x.method === "check")) done.push({ store: p.store, merchant: null, method: "check", cents: p.cents, feeCents: 0, status: "awaiting_check" });
  for (const p of owing.filter((x) => x.method === "terms")) done.push({ store: p.store, merchant: null, method: "terms", cents: p.cents, feeCents: 0, status: "invoiced" });

  // The order stays pending_approval; approveOrder sets invoiceOpen and releases what's paid.
  if (done.length) await db().insert(payments).values(done.map(row));

  // 6. One WooCommerce order per brand, each with only its own payment, all Dealer Orders (which
  //    reserves the stock) until the order is approved. Payment is already held, so failures
  //    here are recorded for an admin to retry, not shown as a failed checkout.
  const METHOD_NAME = { ach: "ACH", card: "Card", check: "Check", terms: "Net terms" } as const;
  const feeName = `Card processing fee (${feeLabel(settings.cardFeePercent)})`;
  for (const [store, storeLines] of byStore) {
    const mine = done.filter((d) => d.store === store);
    const subtotal = dollars(storeLines.reduce((s, l) => s + l.unitCents * l.quantity - l.discountCents, 0));
    const fee = mine.reduce((s, d) => s + d.feeCents, 0);
    const summary =
      mine
        .map((d) => `${METHOD_NAME[d.method]} $${dollars(d.cents + d.feeCents)}${d.feeCents ? ` incl. $${dollars(d.feeCents)} card fee` : ""}${d.last4 ? ` (…${d.last4})` : ""}${d.method === "terms" && dueDate ? ` (Net ${user.paymentTermsDays}, due ${formatDue(dueDate)})` : ""}`)
        .join(" + ") || "Nothing owed (fully discounted)";
    try {
      const wooOrder = await createWooOrder({
        storeKey: store, user, address, portalOrderId: order.id, portalOrderNumber: order.number, poNumber: input.poNumber, allowMultipleShipments: input.allowMultipleShipments, paid: false, release: false,
        paymentSummary: `${summary} — waiting for approval in the dealer portal. Do not ship yet.`,
        discountCode: discount?.code,
        cardFee: fee ? { label: feeName, amount: dollars(fee) } : undefined,
        lines: storeLines.map((l) => ({ productId: l.productId, variationId: l.variationId, quantity: l.quantity, unitPrice: dollars(l.unitCents), discount: dollars(l.discountCents) })),
      });
      await db().insert(storeOrders).values({ orderId: order.id, store, subtotal, wooOrderId: wooOrder.id, wooStatus: wooOrder.status });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      await db().insert(storeOrders).values({ orderId: order.id, store, subtotal, error });
      await sendEmail({ kind: "order.store_failed", to: await adminNotifyEmails(), subject: `Action needed: order #${order.number} didn't reach ${storeName(store)}`, text: `${error}\n\n${appUrl(`/admin/orders/${order.id}`)}` });
    }
  }

  const cardCents = done.filter((d) => d.method === "card").reduce((s, d) => s + d.cents + d.feeCents, 0);
  const achCents = done.filter((d) => d.method === "ach").reduce((s, d) => s + d.cents, 0);
  const note =
    (isPendingDealer(user) ? " Because your account is new, we'll verify your FFL and SOT first, then review the order and email you once it's approved." : " We'll review it and email you once it's approved.") +
    (cardCents ? ` Your card has been authorized for $${dollars(cardCents)} but won't be charged until then.` : "") +
    (achCents ? ` Your $${dollars(achCents)} bank payment has been submitted and will be voided if the order isn't approved.` : "") +
    (termsCents && dueDate ? ` $${dollars(termsCents)} will be invoiced, due ${formatDue(dueDate)}.` : "") +
    (feeTotalCents ? ` Includes a $${dollars(feeTotalCents)} card processing fee.` : "");
  // After the response: the dealer doesn't wait on the mail provider. sendEmail logs its own failures.
  after(() => notifyOrderPlaced(user, order.id, order.number, dollars(totalCents + feeTotalCents), [...byStore.keys()], note));
  return { ok: true, orderId: order.id };
}

async function notifyOrderPlaced(user: User, orderId: string, number: number, total: string, stores: string[], note: string) {
  const link = appUrl(`/orders/${orderId}`);
  // Account → Notifications → Order notifications. The order is on their Orders page either way.
  if (user.notifyOrders) {
    await sendEmail({
      kind: "order.confirmation",
      to: billingRecipients(user),
      ...(await orderReceived({ name: user.name, number, total, note, url: link })),
    });
  }
  const who = user.company ?? user.name;
  // Staff alerts go to one address (BRANDING.staffEmail), not to the brands' own contacts.
  await sendEmail({
    kind: "order.needs_approval",
    to: await adminNotifyEmails(),
    subject: `Approve order #${number} from ${who} ($${total})`,
    text: `A new dealer order is waiting for approval. Cards are authorized, not charged, until it's approved.\n\n${appUrl("/admin/orders?tab=approvals")}`,
  });
}

/** Nothing left owing except an approved invoice amount, and nothing still clearing. */
export const isClear = (b: ReturnType<typeof balanceOf>) => b.balance - b.invoiced <= 0 && b.clearing <= 0;

/**
 * Call after any payment on an order changes (taken, settled, check received). Closes a
 * net-terms invoice once it's paid and cleared, and releases each brand's held WooCommerce
 * order (→ Processing) once THAT brand is paid: each brand is paid separately, so one brand
 * can ship while another waits on a check. The portal order turns Processing once every
 * brand is clear. Payments from before per-brand payments (no store) count for the whole order.
 */
export async function releaseIfPaid(orderId: string) {
  const [order] = await db().select().from(orders).where(eq(orders.id, orderId));
  // Nothing ships before staff approve the order; approveOrder calls this afterwards.
  if (!order || order.status === "pending_approval") return false;
  const [ps, sos] = await Promise.all([
    db().select().from(payments).where(eq(payments.orderId, orderId)),
    db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId)),
  ]);
  const b = balanceOf(order, ps);
  if (order.invoiceOpen && b.balance <= 0 && b.clearing <= 0) {
    await db().update(orders).set({ invoiceOpen: false }).where(eq(orders.id, orderId));
  }
  // Checks still in the mail, eChecks still clearing or an unpaid return keep a brand on hold.
  const orderClear = isClear(b);
  const perStore = ps.length > 0 && ps.every((p) => p.store);
  let released = false;
  for (const so of sos) {
    // Only orders the portal put on hold: never move a shipped (completed) order back.
    if (!so.wooOrderId || !isStoreKey(so.store) || !(await isHeldWooStatus(so.store, so.wooStatus))) continue;
    const clear = perStore ? isClear(balanceOf({ total: so.subtotal }, ps.filter((p) => p.store === so.store))) : orderClear;
    if (!clear) continue;
    await setWooOrderStatus(so.store, so.wooOrderId, "processing", "Dealer portal: payment cleared — OK to ship.");
    await db().update(storeOrders).set({ wooStatus: "processing", updatedAt: new Date() }).where(eq(storeOrders.id, so.id));
    released = true;
  }
  if (orderClear && (order.status === "awaiting_payment" || order.status === "payment_problem")) {
    await db().update(orders).set({ status: "processing" }).where(eq(orders.id, orderId));
    return true;
  }
  return released;
}

/**
 * An eCheck came back (insufficient funds, etc.). Hold the brand it paid (or the whole order,
 * for a payment from before per-brand payments) and tell the admins.
 */
export async function markPaymentProblem(orderId: string, paymentId: number, reason: string) {
  const [payment] = await db().update(payments).set({ status: "returned", error: reason, updatedAt: new Date() }).where(eq(payments.id, paymentId)).returning();
  // A pending order keeps waiting for approval (approving it then marks the problem).
  const [order] = await db()
    .update(orders)
    .set({ status: sql`case when ${orders.status} = 'pending_approval' then ${orders.status} else 'payment_problem' end` })
    .where(eq(orders.id, orderId))
    .returning();
  const sos = await db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId));
  for (const so of sos) {
    if (payment?.store && so.store !== payment.store) continue;
    if (so.wooOrderId && isStoreKey(so.store) && so.wooStatus !== "completed") {
      await setWooOrderStatus(so.store, so.wooOrderId, "on-hold", `Dealer portal: payment problem — ${reason}. Do not ship.`);
      await db().update(storeOrders).set({ wooStatus: "on-hold", updatedAt: new Date() }).where(eq(storeOrders.id, so.id));
    }
  }
  await sendEmail({ kind: "order.payment_problem", to: await adminNotifyEmails(), subject: `Payment problem on order #${order?.number}`, text: `${reason}\n\n${appUrl(`/admin/orders/${orderId}`)}` });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * An order as `user` may see it, or null. Dealers: their own orders only. Brand admins:
 * only orders that include their brand. Super admins: any order.
 */
export async function getOrderForUser(user: User, orderId: string) {
  if (!UUID.test(orderId)) return null;
  const where = user.role === "dealer" ? and(eq(orders.id, orderId), eq(orders.userId, user.id)) : eq(orders.id, orderId);
  const [order] = await db().select().from(orders).where(where);
  if (!order) return null;
  const [lines, sos, ps] = await Promise.all([
    db().select().from(orderLines).where(eq(orderLines.orderId, orderId)),
    db().select().from(storeOrders).where(eq(storeOrders.orderId, orderId)),
    db().select().from(payments).where(eq(payments.orderId, orderId)),
  ]);
  if (user.role === "brand_admin" && !sos.some((s) => s.store === user.brandSlug)) return null;
  return { order, lines, storeOrders: sos, payments: ps };
}
