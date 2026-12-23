import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, ne } from "drizzle-orm";
import { db, users, type User } from "@/lib/db";
import { can } from "@/lib/auth/roles";
import { appUrl, sendEmail } from "@/lib/email";
import { confirmEmailChange, emailChanged, emailChangeRequested } from "@/lib/email-templates";
import { inviteStudioMember, removeStudioMember } from "@/sanity/members";

/**
 * Changing a sign-in email. Staff can do it outright (Admin → Dealers); anyone can change their
 * own from Account → Profile, which takes their password and a click on a link sent to the new
 * address, so a typo or a stolen session can't move the account. The old address hears about
 * it both when it's asked for and when it's done.
 */

export const EMAIL_CHANGE_HOURS = 24;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Is this address free for `userId` (no other account signs in with it)? */
export async function emailTaken(email: string, userId: string): Promise<boolean> {
  const [row] = await db().select({ id: users.id }).from(users).where(and(eq(users.email, email), ne(users.id, userId)));
  return Boolean(row);
}

/** Store the pending change and email the link (to the new address) and a heads-up (to the old one). */
export async function startEmailChange(user: User, email: string): Promise<{ ok: boolean }> {
  const token = randomBytes(32).toString("base64url");
  await db()
    .update(users)
    .set({ pendingEmail: email, pendingEmailTokenHash: sha256(token), pendingEmailExpires: new Date(Date.now() + EMAIL_CHANGE_HOURS * 3600_000) })
    .where(eq(users.id, user.id));
  const url = appUrl(`/confirm-email?token=${token}`);
  const [sent] = await Promise.all([
    sendEmail({ to: email, kind: "account.email_confirm", sensitive: true, ...(await confirmEmailChange({ name: user.name, from: user.email, to: email, url, hours: EMAIL_CHANGE_HOURS })) }),
    sendEmail({ to: user.email, kind: "account.email_change_requested", ...(await emailChangeRequested({ name: user.name, to: email, hours: EMAIL_CHANGE_HOURS })) }),
  ]);
  return { ok: sent.ok };
}

export const CLEARED_EMAIL_CHANGE = { pendingEmail: null, pendingEmailTokenHash: null, pendingEmailExpires: null } satisfies Partial<User>;

export async function cancelEmailChange(userId: string) {
  await db().update(users).set(CLEARED_EMAIL_CHANGE).where(eq(users.id, userId));
}

/** The account a confirmation link belongs to, if the link is still good. */
export async function findPendingEmailChange(token: string): Promise<User | null> {
  if (!token || token.length > 100) return null;
  const [user] = await db()
    .select()
    .from(users)
    .where(and(eq(users.pendingEmailTokenHash, sha256(token)), gt(users.pendingEmailExpires, new Date())));
  return user?.pendingEmail ? user : null;
}

/**
 * Switch the sign-in email and tell both addresses. Clears any password link (it went to the
 * old address) and any pending change. Moves Sanity Studio membership for staff who edit content.
 * Returns null if the address was taken in the meantime.
 */
export async function applyEmailChange(user: User, email: string, opts: { bySelf: boolean }) {
  const from = user.email;
  const [updated] = await db()
    .update(users)
    .set({ email, setupTokenHash: null, setupTokenExpires: null, ...CLEARED_EMAIL_CHANGE })
    .where(eq(users.id, user.id))
    .returning()
    .catch(() => [] as User[]); // unique clash with an account made a moment ago
  if (!updated) return null;

  await Promise.all([
    sendEmail({ to: from, kind: "account.email_changed", ...(await emailChanged({ name: user.name, from, to: email, toOldAddress: true, bySelf: opts.bySelf })) }),
    sendEmail({ to: email, kind: "account.email_changed", ...(await emailChanged({ name: user.name, from, to: email, toOldAddress: false, bySelf: opts.bySelf })) }),
  ]);

  // Studio membership is by email: move it, so the old address loses access.
  let studio: { ok: boolean; message: string } | null = null;
  if (user.role !== "dealer" && can(user, "content.edit")) {
    const [removed, invited] = await Promise.all([removeStudioMember(from), inviteStudioMember(email)]);
    studio = { ok: removed.ok && invited.ok, message: `Sanity Studio: ${invited.message} ${removed.ok ? "The old address lost Studio access." : removed.message}` };
  }
  return { updated, studio };
}
