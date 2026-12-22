import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, storeCustomers, type Address, type User } from "@/lib/db";
import { woo, WooError, type WooOrder } from "./client";
import { billingAddressFor } from "@/lib/billing";
import { getStore, type StoreKey } from "./stores";
import { wooNet30Meta } from "./customer-role";

function wooAddress(a: Address, email?: string) {
  return {
    first_name: a.firstName,
    last_name: a.lastName,
    company: a.company ?? "",
    address_1: a.address1,
    address_2: a.address2 ?? "",
    city: a.city,
    state: a.state,
    postcode: a.postcode,
    country: "US",
    phone: a.phone ?? "",
    ...(email ? { email } : {}),
  };
}

/** Find or create the dealer's customer account in a store and remember the link. */
export async function ensureWooCustomer(storeKey: StoreKey, user: User, address: Address): Promise<number> {
  const [link] = await db()
    .select()
    .from(storeCustomers)
    .where(and(eq(storeCustomers.userId, user.id), eq(storeCustomers.store, storeKey)));
  if (link) return link.wooCustomerId;

  const store = getStore(storeKey);
  const existing = await woo<{ id: number }[]>(store, "/customers", { query: { email: user.email, role: "all" } });
  let id = existing.data[0]?.id;
  // Already a customer there: bring the Net 30 Dealer role in line with their terms.
  if (id) await woo(store, `/customers/${id}`, { method: "PUT", body: { meta_data: [wooNet30Meta(user)] } }).catch(() => undefined);
  if (!id) {
    const created = await woo<{ id: number }>(store, "/customers", {
      method: "POST",
      body: {
        email: user.email,
        first_name: address.firstName,
        last_name: address.lastName,
        username: user.email,
        // Stores set not to generate account passwords refuse a customer without one ("Missing
        // parameter(s): password"). Dealers don't log in to the store through the portal; they can
        // use "Lost password" there if they ever want to.
        password: randomBytes(24).toString("base64url"),
        billing: wooAddress(billingAddressFor(user) ?? address, user.billingEmail ?? user.email),
        shipping: wooAddress(address),
        // wooNet30Meta: the store's mu-plugin gives dealers on Net terms the Net 30 Dealer role.
        meta_data: [{ key: "_dealer_portal_user_id", value: user.id }, wooNet30Meta(user)],
      },
    });
    id = created.data.id;
  }
  await db().insert(storeCustomers).values({ userId: user.id, store: storeKey, wooCustomerId: id }).onConflictDoNothing();
  return id;
}

export type NewStoreOrder = {
  storeKey: StoreKey;
  user: User;
  address: Address;
  portalOrderId: string;
  portalOrderNumber: number;
  poNumber?: string | null;
  /** The dealer allowed multiple shipments at checkout (told to the brand in the customer note). */
  allowMultipleShipments?: boolean;
  paid: boolean;
  /** Ship now although not paid yet (dealer on net terms). Goes to Processing, not marked paid. */
  release?: boolean;
  paymentSummary: string;
  /** Portal discount code used on the order, if any (noted on the Woo order). */
  discountCode?: string;
  /** `discount` is this line's share of the discount code, in dollars. */
  lines: { productId: number; variationId: number; quantity: number; unitPrice: string; discount?: string }[];
  /** Card processing fee charged on top for this brand (dollars), added as a fee line. */
  cardFee?: { label: string; amount: string };
};

/**
 * The Woo order's customer note, which the brand's shipping staff see: the PO number, and
 * whether the order may go out in several shipments or must ship in full.
 */
export function wooCustomerNote(poNumber: string | null | undefined, allowMultipleShipments: boolean | undefined) {
  const shipping = allowMultipleShipments
    ? "SHIPPING: Multiple shipments allowed. Ship items as they're ready; each shipment is debited separately."
    : "SHIPPING: Ship in full. Hold until every item on the order is ready.";
  return [poNumber ? `PO: ${poNumber}` : "", shipping].filter(Boolean).join("\n");
}

/** The order status's name in WooCommerce, from the store's own plugin. The portal looks up its slug by this name. */
export const DEALER_ORDER_STATUS_NAME = "Dealer Order";

/** Found slugs (or null: the store has no such status), per store, for this server instance. */
const dealerStatusCache = new Map<StoreKey, { slug: string | null; at: number }>();
const CACHE_MS = 60 * 60_000;

/**
 * The slug of the store's "Dealer Order" status (added by a plugin on the store, not by the
 * portal), e.g. "dealer-order". WooCommerce lists every status with its name and slug at
 * /reports/orders/totals. Null if the store has none, so callers fall back to On hold.
 */
export async function dealerOrderStatus(storeKey: StoreKey): Promise<string | null> {
  const hit = dealerStatusCache.get(storeKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.slug;
  try {
    const { data } = await woo<{ slug: string; name: string }[]>(getStore(storeKey), "/reports/orders/totals");
    const want = DEALER_ORDER_STATUS_NAME.toLowerCase();
    const slug = data.find((s) => s.name.trim().toLowerCase() === want)?.slug.replace(/^wc-/, "") ?? null;
    dealerStatusCache.set(storeKey, { slug, at: Date.now() });
    return slug;
  } catch (err) {
    console.error(`[woo] couldn't look up the ${DEALER_ORDER_STATUS_NAME} status for ${storeKey}`, err);
    return hit?.slug ?? null;
  }
}

/** Is the brand's WooCommerce order still held by the portal (a Dealer Order, On hold or Pending), waiting to go to Processing? */
export async function isHeldWooStatus(storeKey: StoreKey, status: string | null | undefined): Promise<boolean> {
  if (!status) return false;
  if (status === "on-hold" || status === "pending") return true;
  return status === (await dealerOrderStatus(storeKey));
}

/** WooCommerce refused the status (the store's Dealer Order plugin was turned off, say). */
function statusRejected(err: unknown) {
  if (!(err instanceof WooError) || err.status !== 400) return false;
  const b = err.body as { code?: string; data?: { params?: Record<string, unknown> } } | null;
  return b?.code === "rest_invalid_param" && Boolean(b.data?.params?.status);
}

/**
 * Create the brand's WooCommerce order with the store's "Dealer Order" status. Dealer prices
 * are sent as explicit line totals. Only an order created already paid or released (a retry
 * after approval) goes straight to Processing. A store without that status gets On hold, with
 * a note saying why.
 */
export async function createWooOrder(o: NewStoreOrder): Promise<WooOrder> {
  const store = getStore(o.storeKey);
  const customerId = await ensureWooCustomer(o.storeKey, o.user, o.address);
  if (o.paid || o.release) return postOrder(o, store, customerId, "processing");
  // Always look the slug up by the status's name. Guessing the usual slug isn't safe: a store can
  // have that slug under another name (one store's "dealer-order" is "Dealer Shipped"), and the
  // order would then look shipped. The lookup is cached per server instance for an hour.
  const slug = await dealerOrderStatus(o.storeKey);
  if (slug) {
    try {
      return await postOrder(o, store, customerId, slug);
    } catch (err) {
      if (!statusRejected(err)) throw err;
      dealerStatusCache.delete(o.storeKey);
    }
  }
  const data = await postOrder(o, store, customerId, "on-hold");
  await addOrderNote(o.storeKey, data.id, `Dealer portal: created On hold because this store has no "${DEALER_ORDER_STATUS_NAME}" order status.`);
  return data;
}

async function postOrder(o: NewStoreOrder, store: ReturnType<typeof getStore>, customerId: number, status: string): Promise<WooOrder> {
  const { data } = await woo<WooOrder>(store, "/orders", {
    method: "POST",
    body: {
      status,
      set_paid: o.paid,
      customer_id: customerId,
      payment_method: "dealer_portal",
      payment_method_title: "Dealer Portal",
      // Billing details from the dealer's Billing page; shipping is this order's address.
      billing: wooAddress(billingAddressFor(o.user) ?? o.address, o.user.billingEmail ?? o.user.email),
      shipping: wooAddress(o.address),
      customer_note: wooCustomerNote(o.poNumber, o.allowMultipleShipments),
      line_items: o.lines.map((l) => {
        // subtotal = before the discount code, total = after. WooCommerce shows the gap as a discount.
        const subtotalCents = Math.round(Number(l.unitPrice) * 100) * l.quantity;
        const totalCents = subtotalCents - Math.round(Number(l.discount ?? 0) * 100);
        return {
          product_id: l.productId,
          ...(l.variationId ? { variation_id: l.variationId } : {}),
          quantity: l.quantity,
          subtotal: (subtotalCents / 100).toFixed(2),
          total: (totalCents / 100).toFixed(2),
        };
      }),
      // So the Woo order total matches what this brand's Authorize.net account charged.
      ...(o.cardFee && Number(o.cardFee.amount) > 0 ? { fee_lines: [{ name: o.cardFee.label, total: o.cardFee.amount, tax_status: "none" }] } : {}),
      meta_data: [
        // Dealers are tax-exempt resellers: WooCommerce skips tax when it totals an order with
        // this set, so the order matches what the portal charged (no tax).
        { key: "is_vat_exempt", value: "yes" },
        { key: "_dealer_portal_order_id", value: o.portalOrderId },
        { key: "_dealer_portal_order_number", value: String(o.portalOrderNumber) },
        { key: "_dealer_portal_payment", value: o.paymentSummary },
        ...(o.discountCode ? [{ key: "_dealer_portal_discount_code", value: o.discountCode }] : []),
        // WooCommerce's Origin column (order attribution). Without these, an order made through
        // the API shows as "Web admin"; with them it shows "Source: Dealer Portal".
        { key: "_wc_order_attribution_source_type", value: "utm" },
        { key: "_wc_order_attribution_utm_source", value: "Dealer Portal" },
      ],
    },
  });
  await addOrderNote(
    o.storeKey,
    data.id,
    `Placed by the dealer through the Dealer Portal (not entered by staff). Portal order #${o.portalOrderNumber}. Payment: ${o.paymentSummary}${o.discountCode ? `. Discount code: ${o.discountCode}` : ""}`,
  );
  return data;
}

export async function setWooOrderStatus(storeKey: StoreKey, wooOrderId: number, status: "processing" | "on-hold" | "cancelled", note?: string) {
  const store = getStore(storeKey);
  await woo(store, `/orders/${wooOrderId}`, {
    method: "PUT",
    body: { status, ...(status === "processing" ? { set_paid: true } : {}) },
  });
  if (note) await addOrderNote(storeKey, wooOrderId, note);
}

export async function addOrderNote(storeKey: StoreKey, wooOrderId: number, note: string) {
  await woo(getStore(storeKey), `/orders/${wooOrderId}/notes`, { method: "POST", body: { note, customer_note: false } });
}

/** Read tracking numbers saved by the common "Shipment Tracking" plugins, if any. */
export function trackingFromOrder(order: WooOrder): string | null {
  const meta = order.meta_data?.find((m) => m.key === "_wc_shipment_tracking_items");
  if (!Array.isArray(meta?.value)) return null;
  const items = meta.value as { tracking_provider?: string; custom_tracking_provider?: string; tracking_number?: string }[];
  const text = items
    .filter((i) => i.tracking_number)
    .map((i) => `${i.tracking_provider || i.custom_tracking_provider || ""} ${i.tracking_number}`.trim())
    .join(", ");
  return text || null;
}

/** Portal order status → the matching WooCommerce status (null = leave Woo alone). */
export const WOO_STATUS_FOR: Record<string, string | null> = {
  processing: "processing",
  awaiting_payment: "on-hold",
  payment_problem: "on-hold",
  failed: "failed",
  cancelled: "cancelled",
};

/**
 * Admin edits pushed to a brand's WooCommerce order: status (without marking it paid),
 * shipping address and PO number. Only the fields given are changed.
 */
export async function updateWooOrderDetails(
  storeKey: StoreKey,
  wooOrderId: number,
  changes: { status?: string; shipping?: Address; customerNote?: { poNumber: string | null; allowMultipleShipments: boolean } },
  note?: string,
) {
  const body: Record<string, unknown> = {};
  if (changes.status) body.status = changes.status;
  if (changes.shipping) body.shipping = wooAddress(changes.shipping);
  if (changes.customerNote) body.customer_note = wooCustomerNote(changes.customerNote.poNumber, changes.customerNote.allowMultipleShipments);
  if (Object.keys(body).length) await woo(getStore(storeKey), `/orders/${wooOrderId}`, { method: "PUT", body });
  if (note) await addOrderNote(storeKey, wooOrderId, note);
}
