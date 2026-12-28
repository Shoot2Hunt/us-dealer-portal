"use server";

import { after } from "next/server";
import { refresh } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { emailProblem } from "@/lib/email-address";
import { phoneField } from "@/lib/phone";
import { db, orders, users, type Address } from "@/lib/db";
import {
  checkPassword,
  hashPassword,

  requireSignedIn,
  signOutOtherSessions,
  isRememberedSession,
  startSession,
  twoFactorEnabled,
} from "@/lib/auth/session";
import { checkSecondFactor } from "@/lib/auth/two-factor";
import { CLEARED_EMAIL_CODE, consumeEmailCode, sendEmailCode } from "@/lib/auth/email-code";
import { rateLimit, tooManyMessage } from "@/lib/rate-limit";
import { passwordProblem } from "@/lib/auth/password-policy";
import { decryptSecret, encryptSecret, newRecoveryCodes, newTotpSecret, verifyTotp } from "@/lib/auth/totp";
import { sendEmail } from "@/lib/email";
import { passwordChanged, twoFactorEnabled as twoFactorEnabledEmail } from "@/lib/email-templates";
import { reportError } from "@/lib/errors";
import { cancelEmailChange, emailTaken, EMAIL_CHANGE_HOURS, startEmailChange } from "@/lib/email-change";
import { logAccess } from "@/lib/access-log";

export type AccountState = { error?: string; ok?: boolean; message?: string; codes?: string[] } | undefined;

const failure = (scope: string, err: unknown): AccountState => ({
  error: `Something went wrong on our side. Please try again. If it keeps happening, contact us and mention reference ${reportError(scope, err)}.`,
});

/** Send a security email after the response, without failing the action if it can't be sent. */
function notify(scope: string, send: () => Promise<unknown>) {
  after(async () => {
    try {
      await send();
    } catch (err) {
      reportError(scope, err);
    }
  });
}

// --- Profile ---

const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  phone: phoneField,
});

const addressSchema = z.object({
  firstName: z.string().trim().min(1, "Enter a first name for shipping"),
  lastName: z.string().trim().min(1, "Enter a last name for shipping"),
  company: z.string().trim().optional(),
  address1: z.string().trim().min(3, "Enter a street address"),
  address2: z.string().trim().optional(),
  city: z.string().trim().min(2, "Enter a city"),
  state: z.string().trim().min(2, "Enter a state"),
  postcode: z.string().trim().min(3, "Enter a ZIP code"),
  phone: phoneField,
});

const opt = (form: FormData, key: string) => String(form.get(key) ?? "").trim() || undefined;

export async function updateProfile(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  // One set of fields (ProfileForm): the first and last name and phone are also the account's
  // name and phone. Both names are required; the phone is optional.
  const first = opt(form, "ship_firstName");
  const last = opt(form, "ship_lastName");
  if (!first || !last) return { error: "Enter your first and last name." };
  const parsed = profileSchema.safeParse({ name: `${first} ${last}`, phone: opt(form, "ship_phone") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  // Default shipping address (anyone can order, admins included): optional, but once any
  // street-address field is filled in, it must be complete.
  let shippingAddress: Address | null = null;
  const raw = Object.fromEntries(Object.keys(addressSchema.shape).map((k) => [k, opt(form, `ship_${k}`)]));
  const ADDRESS_LINES = ["company", "address1", "address2", "city", "state", "postcode"];
  if (ADDRESS_LINES.some((k) => raw[k])) {
    const addr = addressSchema.safeParse(raw);
    if (!addr.success) return { error: addr.error.issues[0]?.message };
    shippingAddress = { ...addr.data, state: addr.data.state.toUpperCase() };
  }

  try {
    await db()
      .update(users)
      .set({ name: parsed.data.name, phone: parsed.data.phone ?? null, shippingAddress })
      .where(eq(users.id, user.id));
  } catch (err) {
    return failure("update profile", err);
  }
  refresh();
  return { ok: true, message: "Profile saved." };
}

// --- Password ---

export async function changePassword(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  const current = String(form.get("current") ?? "");
  const password = String(form.get("password") ?? "");
  const confirm = String(form.get("confirm") ?? "");
  const problem = await passwordProblem(password, { email: user.email, name: user.name });
  if (problem) return { error: problem };
  if (password !== confirm) return { error: "The new passwords don't match." };
  if (password === current) return { error: "Choose a password that's different from your current one." };

  try {
    if (!user.passwordHash || !(await checkPassword(current, user.passwordHash))) {
      return { error: "Your current password isn't right." };
    }
    // Other devices are signed out; this browser gets a fresh session.
    const updated = await signOutOtherSessions(user.id, { passwordHash: await hashPassword(password), passwordChangedAt: new Date() });
    await startSession(updated, { remember: await isRememberedSession() });
  } catch (err) {
    return failure("change password", err);
  }
  notify("password changed email", async () =>
    sendEmail({ to: user.email, kind: "password.changed", ...(await passwordChanged({ name: user.name })) }),
  );
  refresh();
  return { ok: true, message: "Password changed. Any other devices signed in to your account have been signed out." };
}

export async function signOutEverywhere(): Promise<void> {
  const user = await requireSignedIn();
  try {
    await startSession(await signOutOtherSessions(user.id), { remember: await isRememberedSession() });
  } catch (err) {
    reportError("sign out everywhere", err);
    throw err;
  }
  refresh();
}

// --- Two-step verification ---

/**
 * Step 1: make a secret and show the QR code. Nothing changes for sign-in until it's confirmed.
 * Also how someone getting codes by email switches to an app (email keeps working until then).
 */
export async function beginTwoFactorSetup(): Promise<void> {
  const user = await requireSignedIn();
  if (twoFactorEnabled(user) && user.twoFactorMethod !== "email") return;
  await db()
    .update(users)
    .set({
      totpPendingSecret: encryptSecret(newTotpSecret()),
      // Drop a half-finished email setup.
      ...(twoFactorEnabled(user) ? {} : { twoFactorMethod: null, ...CLEARED_EMAIL_CODE }),
    })
    .where(eq(users.id, user.id));
  refresh();
}

export async function cancelTwoFactorSetup(): Promise<void> {
  const user = await requireSignedIn();
  await db()
    .update(users)
    .set({ totpPendingSecret: null, ...(twoFactorEnabled(user) ? {} : { twoFactorMethod: null, ...CLEARED_EMAIL_CODE }) })
    .where(eq(users.id, user.id));
  refresh();
}

/**
 * Two-step verification by email, step 1 (and "send another code"): mark the setup as started
 * (method "email", not yet enabled) and email a code to prove the inbox works.
 */
export async function beginEmailTwoFactor(): Promise<AccountState> {
  const user = await requireSignedIn();
  if (twoFactorEnabled(user)) return { error: "Two-step verification is already on." };
  try {
    if (user.twoFactorMethod !== "email" || user.totpPendingSecret) {
      await db().update(users).set({ twoFactorMethod: "email", totpPendingSecret: null }).where(eq(users.id, user.id));
    }
    const sent = await sendEmailCode(user, { setup: true });
    if (!sent.ok) return { error: sent.error };
    refresh();
  } catch (err) {
    return failure("begin email 2fa", err);
  }
  return { ok: true, message: `Code sent to ${user.email}.` };
}

/** Step 2: the code from the email. Then it's on. */
export async function confirmEmailTwoFactor(_: AccountState, form: FormData): Promise<AccountState> {
  const result = await enableEmailTwoFactor(form);
  if (result?.ok) refresh();
  return result;
}

/** The first-sign-in setup screen: as confirmEmailTwoFactor, minus the refresh (the screen moves on itself). */
export async function confirmFirstEmailTwoFactor(_: AccountState, form: FormData): Promise<AccountState> {
  return enableEmailTwoFactor(form);
}

async function enableEmailTwoFactor(form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  if (twoFactorEnabled(user)) return { error: "Two-step verification is already on." };
  if (user.twoFactorMethod !== "email" || !user.emailCodeHash) return { error: "Setup expired. Send a new code." };
  try {
    // Guessing a 6-digit code: a handful of tries, then wait.
    const limit = await rateLimit(`2fa-email-setup:${user.id}`, 8, 15);
    if (!limit.ok) return { error: tooManyMessage(limit.retryMinutes) };
    if (!(await consumeEmailCode(user, String(form.get("code") ?? "")))) {
      return { error: "That code isn't right or has expired. Check the latest email from us, or send a new code." };
    }
    await db()
      .update(users)
      .set({
        twoFactorMethod: "email",
        totpEnabledAt: new Date(),
        totpSecret: null,
        totpPendingSecret: null,
        totpLastStep: null,
        totpFailedAttempts: 0,
        totpLockedUntil: null,
        // Recovery codes are for a lost phone; email accounts don't need them.
        recoveryCodeHashes: null,
        ...CLEARED_EMAIL_CODE,
        twoFactorRequired: false,
      })
      .where(eq(users.id, user.id));
  } catch (err) {
    return failure("enable email 2fa", err);
  }
  notify("2fa enabled email", async () =>
    sendEmail({ to: user.email, kind: "2fa.enabled", ...(await twoFactorEnabledEmail({ name: user.name, method: "email" })) }),
  );
  return { ok: true, message: "Two-step verification is on. We'll email you a code each time you sign in." };
}

/** Step 2: the user proves their app is set up by entering a code. Then it's on. */
export async function confirmTwoFactorSetup(_: AccountState, form: FormData): Promise<AccountState> {
  const result = await enableTwoFactor(form);
  if (result?.ok) refresh();
  return result;
}

/**
 * The first-sign-in setup screen. Same as confirmTwoFactorSetup, minus the refresh: the screen moves on
 * to the profile itself, after handing over the recovery codes.
 */
export async function confirmFirstTwoFactor(_: AccountState, form: FormData): Promise<AccountState> {
  return enableTwoFactor(form);
}

async function enableTwoFactor(form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  // Already on by email is fine: that's switching to the app.
  if (twoFactorEnabled(user) && user.twoFactorMethod !== "email") return { error: "Two-step verification is already on." };
  if (!user.totpPendingSecret) return { error: "Setup expired. Start again." };

  let codes: string[];
  try {
    const secret = decryptSecret(user.totpPendingSecret);
    const step = verifyTotp(secret, String(form.get("code") ?? ""));
    if (step == null) return { error: "That code didn't match. Make sure you scanned the code on this page, then enter the current 6-digit code." };
    const recovery = newRecoveryCodes();
    codes = recovery.codes;
    await db()
      .update(users)
      .set({
        totpSecret: user.totpPendingSecret,
        totpPendingSecret: null,
        totpEnabledAt: new Date(),
        totpLastStep: step,
        totpFailedAttempts: 0,
        totpLockedUntil: null,
        recoveryCodeHashes: recovery.hashes,
        twoFactorMethod: "app",
        ...CLEARED_EMAIL_CODE,
        // First-sign-in setup is done; from here the Studio → Security policy decides.
        twoFactorRequired: false,
      })
      .where(eq(users.id, user.id));
  } catch (err) {
    return failure("enable 2fa", err);
  }
  notify("2fa enabled email", async () =>
    sendEmail({ to: user.email, kind: "2fa.enabled", ...(await twoFactorEnabledEmail({ name: user.name, method: "app" })) }),
  );
  return { ok: true, codes, message: "Two-step verification is on." };
}

export async function regenerateRecoveryCodes(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  if (!twoFactorEnabled(user)) return { error: "Turn on two-step verification first." };
  let codes: string[];
  try {
    const check = await checkSecondFactor(user, String(form.get("code") ?? ""));
    if (!check.ok) return { error: check.error };
    const recovery = newRecoveryCodes();
    codes = recovery.codes;
    await db().update(users).set({ recoveryCodeHashes: recovery.hashes }).where(eq(users.id, user.id));
  } catch (err) {
    return failure("regenerate recovery codes", err);
  }
  refresh();
  return { ok: true, codes, message: "New recovery codes created. Your old codes no longer work." };
}

// --- Sign-in email ---

/**
 * Profile → Change email: takes the current password, then emails a confirmation link to the new
 * address (src/lib/email-change.ts). Nothing changes until that link is clicked.
 */
export async function requestEmailChange(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const problem = emailProblem(email);
  if (problem) return { error: problem };
  if (email === user.email.toLowerCase()) return { error: "That's already your email." };
  try {
    // Guessing the password from a signed-in browser: a handful of tries, then wait.
    const limit = await rateLimit(`email-change:${user.id}`, 5, 60);
    if (!limit.ok) return { error: tooManyMessage(limit.retryMinutes) };
    if (!user.passwordHash || !(await checkPassword(password, user.passwordHash))) return { error: "Your password isn't right." };
    if (await emailTaken(email, user.id)) return { error: "That email is already used by another account. Each account needs its own email." };
    const sent = await startEmailChange(user, email);
    await logAccess("email_change_requested", user);
    refresh();
    if (!sent.ok) return { error: `We couldn't send the confirmation email to ${email}. Check the address and try again.` };
    return { ok: true, message: `Check ${email} for a link to confirm the change. It works for ${EMAIL_CHANGE_HOURS} hours. Until then, keep signing in with ${user.email}.` };
  } catch (err) {
    return failure("email change", err);
  }
}

/** Drop a change that's waiting for confirmation (the link stops working). */
export async function cancelPendingEmail(): Promise<AccountState> {
  const user = await requireSignedIn();
  try {
    await cancelEmailChange(user.id);
    refresh();
    return { ok: true, message: "Email change cancelled." };
  } catch (err) {
    return failure("cancel email change", err);
  }
}

// --- Email notifications ---

/** Account → Notifications: which optional emails to get (login alerts too). Security, payment and policy emails always go out. */
export async function updateNotifications(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  try {
    await db()
      .update(users)
      .set({
        notifyOrders: form.get("notifyOrders") === "on",
        notifyShipping: form.get("notifyShipping") === "on",
        notifyProducts: form.get("notifyProducts") === "on",
        notifyAnnouncements: form.get("notifyAnnouncements") === "on",
        notifyPromotions: form.get("notifyPromotions") === "on",
        alertNewSignIn: form.get("alertNewSignIn") === "on",
        alertLockout: form.get("alertLockout") === "on",
      })
      .where(eq(users.id, user.id));
    refresh();
    return { ok: true, message: "Notification settings saved." };
  } catch (err) {
    return failure("notification settings", err);
  }
}

/** Login & security → Login alerts: which security emails to get. */
export async function updateLoginAlerts(_: AccountState, form: FormData): Promise<AccountState> {
  const user = await requireSignedIn();
  try {
    await db()
      .update(users)
      .set({ alertNewSignIn: form.get("alertNewSignIn") === "on", alertLockout: form.get("alertLockout") === "on" })
      .where(eq(users.id, user.id));
    refresh();
    return { ok: true, message: "Login alerts saved." };
  } catch (err) {
    return failure("login alerts", err);
  }
}

/** Archive one of the dealer's own orders (out of My orders, kept under Archived orders), or restore it. */
export async function setOrderArchived(form: FormData) {
  const user = await requireSignedIn();
  const orderId = String(form.get("orderId") ?? "");
  if (!z.uuid().safeParse(orderId).success) return;
  const archive = form.get("archive") === "1";
  // Own orders only: the user id is part of the match.
  await db().update(orders).set({ archivedAt: archive ? new Date() : null }).where(and(eq(orders.id, orderId), eq(orders.userId, user.id)));
  refresh();
}
