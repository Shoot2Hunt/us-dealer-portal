import "server-only";
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db, users, type User } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { signInCode } from "@/lib/email-templates";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Two-step verification by email: a 6-digit code sent to the account's address, for people who
 * don't want to install an authenticator app. Only a keyed hash is stored; a code works once.
 */

export const EMAIL_CODE_MINUTES = 10;
/** Wait this long before sending another code to the same account. */
export const EMAIL_CODE_COOLDOWN_SECONDS = 60;

function key(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return `dealer-portal:email-code:${secret}`;
}

/** Keyed to the user too, so the same code for two accounts hashes differently. */
const hashCode = (userId: string, code: string) => createHmac("sha256", key()).update(`${userId}:${code}`).digest("hex");

export type SendCodeResult = { ok: true } | { ok: false; error: string };

/**
 * Make a new code (replacing any older one) and email it. `setup` changes the wording: confirming
 * the address while turning 2FA on, rather than signing in.
 */
export async function sendEmailCode(user: User, { setup = false } = {}): Promise<SendCodeResult> {
  if (user.emailCodeSentAt && Date.now() - user.emailCodeSentAt.getTime() < EMAIL_CODE_COOLDOWN_SECONDS * 1000) {
    return { ok: false, error: "We just sent you a code. Check your inbox (and spam folder), or wait a minute and send another." };
  }
  // Stops anyone with the password from flooding the inbox.
  const limit = await rateLimit(`2fa-email:${user.id}`, 6, 60);
  if (!limit.ok) return { ok: false, error: `Too many codes sent. Try again in ${limit.retryMinutes} minutes, or contact us.` };

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db()
    .update(users)
    .set({ emailCodeHash: hashCode(user.id, code), emailCodeExpires: new Date(Date.now() + EMAIL_CODE_MINUTES * 60_000), emailCodeSentAt: new Date() })
    .where(eq(users.id, user.id));
  const sent = await sendEmail({
    to: user.email,
    kind: setup ? "2fa.email_setup_code" : "2fa.email_code",
    sensitive: true,
    ...(await signInCode({ name: user.name, code, minutes: EMAIL_CODE_MINUTES, setup })),
  });
  if (sent.ok) return { ok: true };
  // Not sent: allow another try straight away.
  await db().update(users).set({ emailCodeSentAt: null }).where(eq(users.id, user.id));
  return { ok: false, error: "We couldn't send the email. Try again in a minute, or contact us." };
}

/** True if `input` is the user's current emailed code. Uses it up, so it can't be used twice. */
export async function consumeEmailCode(user: User, input: string): Promise<boolean> {
  const digits = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits) || !user.emailCodeHash || !user.emailCodeExpires || user.emailCodeExpires < new Date()) return false;
  const given = Buffer.from(hashCode(user.id, digits));
  const stored = Buffer.from(user.emailCodeHash);
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) return false;
  // Clear it only if it's still the same code, in one statement, so two requests can't both use it.
  const [row] = await db()
    .update(users)
    .set({ emailCodeHash: null, emailCodeExpires: null })
    .where(and(eq(users.id, user.id), eq(users.emailCodeHash, user.emailCodeHash), gt(users.emailCodeExpires, new Date())))
    .returning({ id: users.id });
  return Boolean(row);
}

export const CLEARED_EMAIL_CODE = { emailCodeHash: null, emailCodeExpires: null, emailCodeSentAt: null } satisfies Partial<User>;
