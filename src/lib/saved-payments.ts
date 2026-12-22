import "server-only";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, savedPaymentMethods, users, type SavedPaymentMethod, type User } from "@/lib/db";
import { deletePaymentProfile, describePaymentProfile, merchantByKey, merchantForStore, onlineStores, savePaymentProfile, type SavedProfile } from "@/lib/authnet";
import { cardholderSchema } from "@/lib/cardholder";
import { cardBillTo } from "@/lib/billing";
import { getPaymentSettings } from "@/lib/portal-data";
import { storeName } from "@/lib/woo/stores";
import { reportError } from "@/lib/errors";

/*
 * The card or bank account a dealer keeps on file for auto-debit (src/lib/auto-debit.ts).
 * The details are saved at Authorize.net, once per brand account (each brand has its own and
 * a saved method only works with the account it was saved in). The portal keeps the profile
 * ids and a masked label, never card or bank numbers.
 */

export const savePaymentMethodSchema = z.object({
  method: z.enum(["card", "ach"]),
  /** One Accept.js token per brand account, like paying invoices. */
  tokens: z.record(z.string().max(40), z.object({ dataDescriptor: z.string().max(100), dataValue: z.string().max(4000) })),
  cardholder: cardholderSchema.optional(),
  /** Card expiry as typed, "MM/YY" (Authorize.net only gives it back masked). */
  expires: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/).optional(),
  /** The dealer ticked the auto-debit authorization. */
  agree: z.literal(true),
});
export type SavePaymentMethodInput = z.infer<typeof savePaymentMethodSchema>;

export async function getSavedMethods(userId: string): Promise<SavedPaymentMethod[]> {
  return db().select().from(savedPaymentMethods).where(eq(savedPaymentMethods.userId, userId)).orderBy(asc(savedPaymentMethods.id));
}

/** What to show for a dealer's method on file, e.g. "Visa ending 1111 (exp. 05/27)". Null = none saved. */
export function savedMethodLabel(rows: Pick<SavedPaymentMethod, "label" | "expires">[]): string | null {
  const first = rows[0];
  if (!first) return null;
  return `${first.label}${first.expires ? ` (exp. ${first.expires})` : ""}`;
}

/** Authorize.net's customer id for a dealer: max 20 characters, stable, no personal details. */
const customerIdFor = (user: User) => user.id.replace(/-/g, "").slice(0, 20);

/**
 * Save (or replace) the dealer's payment method in every brand account that takes online
 * payment. All or nothing: if one brand's account refuses it, what was just saved in the others
 * is removed again and the old method stays.
 */
export async function savePaymentMethod(user: User, input: SavePaymentMethodInput): Promise<{ ok: true; label: string } | { ok: false; error: string }> {
  const settings = await getPaymentSettings();
  if (input.method === "card" && !settings.enableCard) return { ok: false, error: "Card payments are turned off." };
  if (input.method === "ach" && !settings.enableAch) return { ok: false, error: "ACH payments are turned off." };
  if (input.method === "card" && !input.cardholder) return { ok: false, error: "Enter the name on the card and the card's address." };
  const stores = onlineStores();
  if (!stores.length) return { ok: false, error: "Online payments aren't set up yet." };
  for (const store of stores) if (!input.tokens[store]) return { ok: false, error: "Payment details are missing. Refresh the page and try again." };

  const existing = await getSavedMethods(user.id);
  const base = {
    merchantCustomerId: customerIdFor(user),
    email: user.billingEmail ?? user.email,
    description: (user.company ?? user.name).slice(0, 255),
    billTo: input.method === "card" ? cardBillTo(user, input.cardholder) : null,
    method: input.method,
  };

  const created: { store: string; profile: SavedProfile; prev?: SavedPaymentMethod }[] = [];
  for (const store of stores) {
    const m = merchantForStore(store)!;
    const prev = existing.find((r) => r.merchant === store);
    let r = await savePaymentProfile(m, { ...base, token: input.tokens[store] }, prev?.customerProfileId);
    // A profile deleted at Authorize.net by hand: start a fresh one. (A token works once, so
    // this only helps when the first call failed before using it, e.g. "record not found".)
    if (!r.ok && prev && /not found/i.test(r.error)) r = await savePaymentProfile(m, { ...base, token: input.tokens[store] }, null);
    if (!r.ok) {
      for (const c of created) if (c.profile.paymentProfileId !== c.prev?.paymentProfileId) await deletePaymentProfile(merchantForStore(c.store)!, c.profile);
      return { ok: false, error: stores.length > 1 ? `${storeName(store)}: ${r.error}` : r.error };
    }
    created.push({ store, profile: { customerProfileId: r.customerProfileId, paymentProfileId: r.paymentProfileId }, prev });
  }

  let label = input.method === "card" ? "Card" : "Bank account";
  for (const c of created) {
    const m = merchantForStore(c.store)!;
    const about = await describePaymentProfile(m, c.profile);
    if (about) label = about.label;
    const row = {
      method: input.method,
      customerProfileId: c.profile.customerProfileId,
      paymentProfileId: c.profile.paymentProfileId,
      label: about?.label ?? label,
      last4: about?.last4 ?? null,
      expires: input.method === "card" ? (input.expires ?? null) : null,
      createdAt: new Date(),
    };
    await db()
      .insert(savedPaymentMethods)
      .values({ userId: user.id, merchant: c.store, ...row })
      .onConflictDoUpdate({ target: [savedPaymentMethods.userId, savedPaymentMethods.merchant], set: row });
    // The replaced card or account is forgotten at Authorize.net too.
    if (c.prev && c.prev.paymentProfileId !== c.profile.paymentProfileId) {
      const gone = await deletePaymentProfile(m, c.prev);
      if (!gone) reportError("saved payment: delete old", new Error("Authorize.net didn't delete the replaced payment profile"), { userId: user.id, store: c.store });
    }
  }
  await db().update(users).set({ autoDebitMethod: input.method, autoDebitAgreedAt: new Date() }).where(eq(users.id, user.id));
  return { ok: true, label };
}

/** Forget the dealer's saved payment method everywhere. Auto-debit stops until they save another. */
export async function removePaymentMethods(userId: string): Promise<{ ok: boolean }> {
  const rows = await getSavedMethods(userId);
  let ok = true;
  for (const r of rows) {
    if (!(await deletePaymentProfile(merchantByKey(r.merchant), r))) {
      ok = false;
      reportError("saved payment: remove", new Error("Authorize.net didn't delete the payment profile"), { userId, store: r.merchant });
    }
    await db().delete(savedPaymentMethods).where(eq(savedPaymentMethods.id, r.id));
  }
  return { ok };
}
