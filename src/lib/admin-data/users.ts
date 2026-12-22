import "server-only";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { db, users, type User } from "@/lib/db";
import { audit } from "@/lib/audit";
import { issueSetupToken, signOutOtherSessions } from "@/lib/auth/session";
import { ADMIN_ROLES, can, isAdminRole, isPendingDealer, type AdminRole } from "@/lib/auth/roles";
import { BRANDS } from "@/lib/brands";
import { appUrl, sendEmail } from "@/lib/email";
import { adminInvite, welcomeApproved } from "@/lib/email-templates";
import { isStoreKey, storeName } from "@/lib/woo/stores";
import { inviteStudioMember } from "@/sanity/members";
import { onNetTerms, syncWooNet30Role } from "@/lib/woo/customer-role";
import { cleanValues, type CollectionDef, type Values } from "./defs";
import type { SaveResult } from "./server";

/**
 * Studio → Users (defs.ts `dealers` and `admins`): dealer and admin accounts in the users
 * table. Only the columns below are ever read or written here, so password hashes, 2FA
 * secrets and setup tokens never reach the browser. The same rules as Admin → Dealers apply:
 * emails are unique, admins can't lower or suspend themselves or the last super admin, and a
 * new role or a suspension signs the person out so it takes effect at once.
 */

export const USER_COLLECTIONS = new Set(["dealers", "admins"]);
export const isUserCollection = (def: CollectionDef) => USER_COLLECTIONS.has(def.key);

const COLUMNS = {
  id: users.id,
  name: users.name,
  email: users.email,
  company: users.company,
  phone: users.phone,
  role: users.role,
  brandSlug: users.brandSlug,
  status: users.status,
  fflNumber: users.fflNumber,
  fflExpires: users.fflExpires,
  sotVerified: users.sotVerified,
  sotExpires: users.sotExpires,
  allowedBrands: users.allowedBrands,
  paymentTermsDays: users.paymentTermsDays,
  creditLimit: users.creditLimit,
  approvedBy: users.approvedBy,
  createdAt: users.createdAt,
};
type Row = Pick<User, keyof typeof COLUMNS>;

const roleFilter = (def: CollectionDef) => (def.key === "dealers" ? eq(users.role, "dealer") : inArray(users.role, [...ADMIN_ROLES]));

function toValues(r: Row): Values {
  return {
    ...r,
    creditLimit: r.creditLimit === null ? null : Number(r.creditLimit),
    allowedBrands: r.allowedBrands ?? [],
    createdAt: r.createdAt.toISOString(),
    pending: isPendingDealer(r),
  };
}

/** Cleaned form values → the columns this collection may set. */
function toColumns(def: CollectionDef, v: Values): Partial<User> {
  const common = { name: String(v.name), email: String(v.email), status: v.status === "suspended" ? ("suspended" as const) : ("active" as const) };
  if (def.key === "admins") {
    const role = v.role as AdminRole;
    return { ...common, role, brandSlug: role === "brand_admin" ? (isStoreKey(String(v.brandSlug)) ? String(v.brandSlug) : BRANDS[0].key) : null };
  }
  const brands = Array.isArray(v.allowedBrands) ? v.allowedBrands.map(String).filter(isStoreKey) : [];
  const terms = typeof v.paymentTermsDays === "number" ? v.paymentTermsDays : null;
  return {
    ...common,
    company: (v.company as string | null) ?? null,
    phone: (v.phone as string | null) ?? null,
    fflNumber: (v.fflNumber as string | null) ?? null,
    fflExpires: (v.fflExpires as string | null) ?? null,
    sotVerified: v.sotVerified === true,
    sotExpires: (v.sotExpires as string | null) ?? null,
    allowedBrands: brands.length ? brands : null,
    paymentTermsDays: terms,
    // A credit limit only means something with terms (as in Admin → Dealers).
    creditLimit: terms !== null && typeof v.creditLimit === "number" ? v.creditLimit.toFixed(2) : null,
  };
}

const invalid = (errors: Record<string, string>): SaveResult => ({ ok: false, status: 400, error: Object.values(errors)[0] ?? "Check the form", errors });

async function emailTaken(email: string, notId: string | null) {
  const [hit] = await db()
    .select({ role: users.role })
    .from(users)
    .where(and(sql`lower(${users.email}) = ${email.toLowerCase()}`, notId ? ne(users.id, notId) : undefined))
    .limit(1);
  return hit ? (hit.role === "dealer" ? "A dealer account already uses this email" : "An admin account already uses this email") : null;
}

async function lastSuperAdmin(userId: string): Promise<boolean> {
  const supers = await db().select({ id: users.id }).from(users).where(and(eq(users.role, "super_admin"), eq(users.status, "active")));
  return supers.length === 1 && supers[0]!.id === userId;
}

export async function listUsers(def: CollectionDef): Promise<Values[]> {
  const rows = await db().select(COLUMNS).from(users).where(roleFilter(def)).orderBy(asc(users.company), asc(users.name));
  return rows.map(toValues);
}

export async function getUser(def: CollectionDef, id: string): Promise<Values | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db().select(COLUMNS).from(users).where(and(eq(users.id, id), roleFilter(def))).limit(1);
  return row ? toValues(row) : null;
}

async function sendSetupLink(user: User, admin: boolean) {
  const token = await issueSetupToken(user.id);
  const setPasswordUrl = appUrl(`/set-password?token=${token}`);
  const message = admin
    ? await adminInvite({ name: user.name, setPasswordUrl })
    : await welcomeApproved({ name: user.name, brandName: storeName(user.allowedBrands?.[0] ?? BRANDS[0].key), setPasswordUrl });
  return sendEmail({ to: user.email, kind: admin ? "onboarding.admin_invite" : "onboarding.welcome", sensitive: true, ...message });
}

/** Studio's "Send welcome email" button on a saved dealer or admin. */
export async function sendWelcome(admin: User, def: CollectionDef, id: string): Promise<{ ok: true; message: string } | { ok: false; status: 400 | 404; error: string }> {
  const [user] = await db().select().from(users).where(and(eq(users.id, id), roleFilter(def))).limit(1);
  if (!user) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  if (user.status === "suspended") return { ok: false, status: 400, error: "They're suspended. Make them active first, then send the welcome email." };
  const sent = await sendSetupLink(user, def.key === "admins");
  await audit(admin, "user.welcome_email", `user:${id}`, { email: user.email, ok: sent.ok, via: "studio" });
  return sent.ok
    ? { ok: true, message: `Sent to ${user.email}.` }
    : { ok: false, status: 400, error: "The email failed to send. See Emails in the portal for the reason, then try again." };
}

export async function createUser(admin: User, def: CollectionDef, input: Values): Promise<SaveResult> {
  const { values, errors } = cleanValues(def, input);
  if (Object.keys(errors).length) return invalid(errors);
  const taken = await emailTaken(String(values.email), null);
  if (taken) return invalid({ email: taken });

  const cols = toColumns(def, values);
  const [user] = await db()
    .insert(users)
    .values({ ...cols, role: cols.role ?? "dealer", name: cols.name!, email: cols.email!, approvedBy: admin.id })
    .onConflictDoNothing()
    .returning();
  if (!user) return invalid({ email: "Another account already uses this email" });

  const isAdmin = def.key === "admins";
  const email = values.sendInvite === true ? await sendSetupLink(user, isAdmin) : null;
  const studio = isAdmin && can(user, "content.edit") ? await inviteStudioMember(user.email) : null;
  await audit(admin, isAdmin ? "admin.create" : "dealer.create", `user:${user.id}`, { email: user.email, role: user.role, via: "studio", emailed: email?.ok ?? false, studioInvite: studio?.ok });
  // On Net terms from the start: an existing store customer with this email gets the Net 30 Dealer role now.
  const woo = !isAdmin && onNetTerms(user) ? await syncWooNet30Role(user) : null;
  const problems = [
    email && !email.ok ? "The welcome email failed to send. See Emails in the portal, or use Send welcome email." : null,
    woo && !woo.ok ? woo.message : null,
    studio && !studio.ok ? studio.message : null,
  ].filter(Boolean);
  const warning = problems.length ? problems.join(" ") : undefined;
  return { ok: true, id: user.id, record: (await getUser(def, user.id))!, warning };
}

export async function updateUser(admin: User, def: CollectionDef, id: string, input: Values): Promise<SaveResult> {
  const existing = await getUser(def, id);
  if (!existing) return { ok: false, status: 404, error: `This ${def.singular.toLowerCase()} no longer exists` };
  const { values, errors } = cleanValues(def, input, existing);
  if (Object.keys(errors).length) return invalid(errors);
  if (String(values.email).toLowerCase() !== String(existing.email).toLowerCase()) {
    return invalid({ email: "Change the email from Admin → Dealers (Change email), so both addresses are told." });
  }
  const changes = toColumns(def, { ...values, email: existing.email });

  if (def.key === "admins") {
    const demoting = existing.role === "super_admin" && (changes.role !== "super_admin" || changes.status !== "active");
    if (demoting && id === admin.id) return invalid({ role: "You can't lower or suspend your own super admin account. Ask another super admin." });
    if (demoting && (await lastSuperAdmin(id))) return invalid({ role: "That's the only super admin. Make someone else a super admin first." });
  }
  if (id === admin.id && changes.status === "suspended") return invalid({ status: "You can't suspend yourself." });

  // A new role or a suspension takes effect now: old sessions carry the old one.
  const signOut = changes.status !== existing.status || (changes.role !== undefined && changes.role !== existing.role);
  const saved = signOut ? await signOutOtherSessions(id, changes) : (await db().update(users).set(changes).where(eq(users.id, id)).returning())[0]!;
  // A dealer put on or taken off Net terms: the store's Net 30 Dealer role follows.
  const termsChanged = def.key === "dealers" && (existing.paymentTermsDays !== null) !== onNetTerms(saved);
  const woo = termsChanged ? await syncWooNet30Role(saved) : null;

  const studio = def.key === "admins" && !can({ role: String(existing.role) }, "content.edit") && isAdminRole(changes.role) && can({ role: changes.role }, "content.edit")
    ? await inviteStudioMember(String(existing.email))
    : null;
  await audit(admin, def.key === "admins" ? "admin.update" : "dealer.update", `user:${id}`, { ...changes, via: "studio", studioInvite: studio?.ok });
  return { ok: true, id, record: (await getUser(def, id))!, warning: woo && !woo.ok ? woo.message : undefined };
}
