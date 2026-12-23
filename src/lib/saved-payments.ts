import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, savedPaymentMethods, users, type SavedPaymentMethod, type User } from "@/lib/db";
import { deletePaymentProfile, describePaymentProfile, merchantByKey, merchantForStore, onlineStores, savePaymentProfile, type SavedProfile } from "@/lib/authnet";
import { cardholderSchema } from "@/lib/cardholder";
import { cardBillTo } from "@/lib/billing";
import { getPaymentSettings } from "@/lib/portal-data";
import { storeName } from "@/lib/woo/stores";
import { reportError } from "@/lib/errors";

/*
 * The cards and bank accounts a dealer keeps on file. The default one is used for auto-debit
 * (src/lib/auto-debit.ts); any of them can pay at checkout. Each is saved at Authorize.net once
 * per brand account (each brand has its own, and a saved method only works with the account it
 * was saved in): one row per account, sharing a groupId. The portal keeps the profile ids and a
 * masked label, never card or bank numbers.
 */

/** How many cards and bank accounts a dealer can keep. Authorize.net allows 10 per customer. */
export const MAX_SAVED_METHODS = 5;

export const savePaymentMethodSchema = z.object({
  method: z.enum(["card", "ach"]),
  /** One Accept.js token per brand account, like paying invoices. */
  tokens: z.record(z.string().max(40), z.object({ dataDescriptor: z.string().max(100), dataValue: z.string().max(4000) })),
  cardholder: cardholderSchema.optional(),
  /** Card expiry as typed, "MM/YY" (Authorize.net only gives it back masked). */
  expires: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/).optional(),
  /** The dealer ticked the auto-debit authorization. */
  agree: z.literal(true),
  /** Make it the one used for auto-debit (the first one saved always is). */
  makeDefault: z.boolean().optional(),
});
export type SavePaymentMethodInput = z.infer<typeof savePaymentMethodSchema>;

export async function getSavedMethods(userId: string): Promise<SavedPaymentMethod[]> {
  return db().select().from(savedPaymentMethods).where(eq(savedPaymentMethods.userId, userId)).orderBy(asc(savedPaymentMethods.id));
}

/** Rows saved before there could be several share no groupId: they're one method. */
export const groupKey = (r: Pick<SavedPaymentMethod, "groupId">) => r.groupId ?? "legacy";

/** One saved card or bank account, with its row for each brand account. */
export type SavedGroup = {
  id: string;
  method: SavedPaymentMethod["method"];
  label: string;
  isDefault: boolean;
  /** Brand accounts (store keys) it can pay. */
  stores: string[];
  rows: SavedPaymentMethod[];
};

/** The dealer's saved methods, oldest first. Exactly one is the default (the oldest, if none is marked). */
export function groupSaved(rows: SavedPaymentMethod[]): SavedGroup[] {
  const groups = [...Map.groupBy(rows, groupKey)].map(([id, rs]) => ({
    id,
    method: rs[0]!.method,
    label: savedMethodLabel(rs)!,
    isDefault: rs.some((r) => r.isDefault),
    stores: rs.map((r) => r.merchant),
    rows: rs,
  }));
  if (groups.length && !groups.some((g) => g.isDefault)) groups[0]!.isDefault = true;
  return groups;
}

export async function getSavedGroups(userId: string): Promise<SavedGroup[]> {
  return groupSaved(await getSavedMethods(userId));
}

/** The default method's rows (one per brand account): what auto-debit charges. */
export function defaultRows(rows: SavedPaymentMethod[]): SavedPaymentMethod[] {
  return groupSaved(rows).find((g) => g.isDefault)?.rows ?? [];
}

const inGroup = (userId: string, id: string) =>
  and(eq(savedPaymentMethods.userId, userId), id === "legacy" ? isNull(savedPaymentMethods.groupId) : eq(savedPaymentMethods.groupId, id));

/** What to show for a dealer's method on file, e.g. "Visa ending 1111 (exp. 05/27)". Null = none saved. */
export function savedMethodLabel(rows: Pick<SavedPaymentMethod, "label" | "expires">[]): string | null {
  const first = rows[0];
  if (!first) return null;
  return `${first.label}${first.expires ? ` (exp. ${first.expires})` : ""}`;
}

/** Authorize.net's customer id for a dealer: max 20 characters, stable, no personal details. */
const customerIdFor = (user: User) => user.id.replace(/-/g, "").slice(0, 20);

/**
 * Save a new card or bank account in every brand account that takes online payment. All or
 * nothing: if one brand's account refuses it, what was just saved in the others is removed again.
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
  const groups = groupSaved(existing);
  if (groups.length >= MAX_SAVED_METHODS) return { ok: false, error: `You can keep up to ${MAX_SAVED_METHODS} payment methods. Remove one first.` };
  const base = {
    merchantCustomerId: customerIdFor(user),
    email: user.billingEmail ?? user.email,
    description: (user.company ?? user.name).slice(0, 255),
    billTo: input.method === "card" ? cardBillTo(user, input.cardholder) : null,
    method: input.method,
  };

  const created: { store: string; profile: SavedProfile }[] = [];
  const undo = async () => {
    for (const c of created) await deletePaymentProfile(merchantForStore(c.store)!, c.profile);
  };
  for (const store of stores) {
    const m = merchantForStore(store)!;
    // The dealer's customer profile in this brand's account, if they've saved anything there: the new one goes under it.
    const customerProfileId = existing.find((r) => r.merchant === store)?.customerProfileId;
    let r = await savePaymentProfile(m, { ...base, token: input.tokens[store] }, customerProfileId);
    // A profile deleted at Authorize.net by hand: start a fresh one. (A token works once, so
    // this only helps when the first call failed before using it, e.g. "record not found".)
    if (!r.ok && customerProfileId && /not found/i.test(r.error)) r = await savePaymentProfile(m, { ...base, token: input.tokens[store] }, null);
    if (!r.ok) {
      await undo();
      return { ok: false, error: stores.length > 1 ? `${storeName(store)}: ${r.error}` : r.error };
    }
    // Authorize.net hands back the existing profile when this exact card or account is already saved.
    if (existing.some((x) => x.merchant === store && x.paymentProfileId === r.paymentProfileId)) {
      await undo();
      return { ok: false, error: `That ${input.method === "card" ? "card" : "bank account"} is already saved.` };
    }
    created.push({ store, profile: { customerProfileId: r.customerProfileId, paymentProfileId: r.paymentProfileId } });
  }

  const groupId = randomUUID();
  const makeDefault = !groups.length || Boolean(input.makeDefault);
  let label = input.method === "card" ? "Card" : "Bank account";
  const rows = [];
  for (const c of created) {
    const about = await describePaymentProfile(merchantForStore(c.store)!, c.profile);
    if (about) label = about.label;
    rows.push({
      userId: user.id,
      merchant: c.store,
      method: input.method,
      customerProfileId: c.profile.customerProfileId,
      paymentProfileId: c.profile.paymentProfileId,
      label: about?.label ?? label,
      last4: about?.last4 ?? null,
      expires: input.method === "card" ? (input.expires ?? null) : null,
      groupId,
      isDefault: makeDefault,
    });
  }
  if (makeDefault) await db().update(savedPaymentMethods).set({ isDefault: false }).where(eq(savedPaymentMethods.userId, user.id));
  await db().insert(savedPaymentMethods).values(rows);
  await db()
    .update(users)
    .set({ ...(makeDefault ? { autoDebitMethod: input.method } : {}), autoDebitAgreedAt: new Date() })
    .where(eq(users.id, user.id));
  return { ok: true, label };
}

/** Use this saved method for auto-debit (and first at checkout). */
export async function setDefaultMethod(userId: string, id: string): Promise<boolean> {
  const group = (await getSavedGroups(userId)).find((g) => g.id === id);
  if (!group) return false;
  await db().update(savedPaymentMethods).set({ isDefault: false }).where(eq(savedPaymentMethods.userId, userId));
  await db().update(savedPaymentMethods).set({ isDefault: true }).where(inGroup(userId, id));
  await db().update(users).set({ autoDebitMethod: group.method }).where(eq(users.id, userId));
  return true;
}

/**
 * Forget one saved method everywhere. If it was the default, the oldest one left takes over;
 * with none left, auto-debit stops until they save another.
 */
export async function removePaymentMethod(userId: string, id: string): Promise<{ ok: boolean; found: boolean }> {
  const groups = await getSavedGroups(userId);
  const group = groups.find((g) => g.id === id);
  if (!group) return { ok: true, found: false };
  let ok = true;
  for (const r of group.rows) {
    if (!(await deletePaymentProfile(merchantByKey(r.merchant), r))) {
      ok = false;
      reportError("saved payment: remove", new Error("Authorize.net didn't delete the payment profile"), { userId, store: r.merchant });
    }
  }
  await db().delete(savedPaymentMethods).where(inGroup(userId, id));
  const next = groups.find((g) => g.id !== id);
  if (group.isDefault && next) await setDefaultMethod(userId, next.id);
  return { ok, found: true };
}
