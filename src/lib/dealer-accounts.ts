import "server-only";
import { and, eq } from "drizzle-orm";
import { accessRequests, db, licenseDocuments, orders, users, type User } from "@/lib/db";
import { issueSetupToken } from "@/lib/auth/session";
import { isPendingDealer } from "@/lib/auth/roles";
import { appUrl, sendEmail } from "@/lib/email";
import { dealerApproved, welcomePending } from "@/lib/email-templates";
import { rejectOrder } from "@/lib/approve-order";

/*
 * New dealers sign up through Request access and can order straight away, before anyone has
 * checked their licenses. Their account is "pending" (a dealer with no approver on record, see
 * isPendingDealer): they see standard dealer prices, their orders wait in Order approvals as
 * every order does, and approving their first order (or their request on the Requests page)
 * approves the account. Denying the request closes the account and rejects its held orders.
 * Account approval by hand is then only needed for existing dealers and their pricing.
 */

type NewDealer = {
  requestId: string;
  name: string;
  email: string;
  company: string;
  phone?: string;
  fflNumber: string;
  fflExpires: string | null;
  sotExpires: string | null;
  /** Payment method on file and the agreements signed at signup (src/lib/payment-terms.ts). */
  payment: {
    autoDebitMethod: "card" | "ach";
    autoDebitAgreedAt: Date;
    net30RequestedAt: Date | null;
    net30SignedName: string | null;
    net30SignerTitle: string | null;
    net30AgreementVersion: string | null;
    net30SignedAt: Date | null;
  };
};

/**
 * Create the pending account for a new access request and email the set-password link.
 * Does nothing when the email already has an account (an existing dealer re-applying, or an
 * admin): those requests are handled on the Requests page as before.
 */
export async function createPendingDealer(r: NewDealer): Promise<"created" | "exists"> {
  const [existing] = await db().select({ id: users.id }).from(users).where(eq(users.email, r.email));
  if (existing) return "exists";
  const [user] = await db()
    .insert(users)
    .values({
      email: r.email, name: r.name, company: r.company, phone: r.phone ?? null, role: "dealer",
      fflNumber: r.fflNumber, fflExpires: r.fflExpires, sotVerified: false, sotExpires: r.sotExpires,
      approvedBy: null,
      // Net 30 is only requested here; an admin approves it by setting net terms (Admin → Dealers).
      autoDebitMethod: r.payment.autoDebitMethod, autoDebitAgreedAt: r.payment.autoDebitAgreedAt,
      net30RequestedAt: r.payment.net30RequestedAt, net30SignedName: r.payment.net30SignedName, net30SignerTitle: r.payment.net30SignerTitle,
      net30AgreementVersion: r.payment.net30AgreementVersion, net30SignedAt: r.payment.net30SignedAt,
      preferredPaymentMethod: r.payment.autoDebitMethod,
    })
    .onConflictDoNothing()
    .returning();
  if (!user) return "exists"; // signed up twice at once
  // Their own FFL/SOT copies, so they can see them on their Account page.
  await db().update(licenseDocuments).set({ userId: user.id }).where(eq(licenseDocuments.accessRequestId, r.requestId));
  const token = await issueSetupToken(user.id);
  await sendEmail({ to: user.email, kind: "onboarding.welcome_pending", sensitive: true, ...(await welcomePending({ name: user.name, setPasswordUrl: appUrl(`/set-password?token=${token}`) })) });
  return "created";
}

/**
 * Approve a pending dealer: record who approved them, mark the SOT verified, close their
 * access request and email them. No-op (returns false) when the dealer is already approved.
 */
export async function approvePendingDealer(userId: string, admin: Pick<User, "id">, opts: { sotVerified?: boolean; sotExpires?: string | null; notify?: boolean } = {}): Promise<boolean> {
  const [dealer] = await db().select().from(users).where(eq(users.id, userId));
  if (!dealer || !isPendingDealer(dealer)) return false;
  const [updated] = await db()
    .update(users)
    .set({ approvedBy: admin.id, sotVerified: opts.sotVerified ?? true, ...(opts.sotExpires !== undefined ? { sotExpires: opts.sotExpires } : {}) })
    .where(and(eq(users.id, userId), eq(users.role, "dealer")))
    .returning();
  if (!updated) return false;
  await db()
    .update(accessRequests)
    .set({ status: "approved", handledBy: admin.id, handledAt: new Date() })
    .where(and(eq(accessRequests.email, dealer.email), eq(accessRequests.status, "pending")));
  if (opts.notify !== false) {
    await sendEmail({ to: dealer.email, kind: "onboarding.approved", ...(await dealerApproved({ name: dealer.name, url: appUrl("/inventory") })) });
  }
  return true;
}

/**
 * The request was denied: close the pending account (suspended, so it can't sign in) and
 * reject every order it has waiting, which voids its payments and puts the stock back.
 */
export async function closePendingDealer(email: string, by: string): Promise<{ closed: boolean; rejected: number; problems: string[] }> {
  const [dealer] = await db().select().from(users).where(eq(users.email, email));
  if (!dealer || !isPendingDealer(dealer)) return { closed: false, rejected: 0, problems: [] };
  await db().update(users).set({ status: "suspended", sessionVersion: dealer.sessionVersion + 1 }).where(eq(users.id, dealer.id));
  const held = await db().select({ id: orders.id }).from(orders).where(and(eq(orders.userId, dealer.id), eq(orders.status, "pending_approval")));
  const problems: string[] = [];
  let rejected = 0;
  for (const o of held) {
    const r = await rejectOrder(o.id, { by, reason: "We couldn't approve your dealer account." });
    if (r.ok) rejected++;
    problems.push(...r.problems);
  }
  return { closed: true, rejected, problems };
}
