import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { db, users, type User } from "@/lib/db";
import { getSecuritySettings } from "@/lib/portal-data";
import { reportError } from "@/lib/errors";
import { can, isAdminRole, isPendingDealer, type Capability } from "./roles";
import { sendEmailCode } from "./email-code";
import {
  readSession,
  readTwoFactorTicket,
  REMEMBER_DAYS,
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  signSession,
  signTwoFactorTicket,
  TWO_FACTOR_COOKIE,
  TWO_FACTOR_MINUTES,
} from "./token";

const cookieBase = SESSION_COOKIE_OPTIONS;

export async function startSession(user: User, { remember = false }: { remember?: boolean } = {}) {
  // Length comes from Studio → Security (clamped to 1–30 days), or REMEMBER_DAYS with "Remember me".
  const days = remember ? REMEMBER_DAYS : (await getSecuritySettings()).sessionDays;
  const token = await signSession({ sub: user.id, role: user.role, v: user.sessionVersion, rm: remember }, days);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, { ...cookieBase, maxAge: days * 24 * 60 * 60 });
  jar.delete(TWO_FACTOR_COOKIE);
}

/**
 * Signed in with "Remember me" (no inactivity timeout, so no idle warning either). Pass it to
 * startSession when replacing this browser's session, so the choice carries over.
 */
export async function isRememberedSession(): Promise<boolean> {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  return !!session?.rm;
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(TWO_FACTOR_COOKIE);
}

/**
 * Sign the user out on every device (old session cookies stop working), and keep
 * this browser signed in with a fresh session. Returns the updated user.
 */
export async function signOutOtherSessions(userId: string, extra: Partial<User> = {}): Promise<User> {
  const [user] = await db()
    .update(users)
    .set({ ...extra, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, userId))
    .returning();
  return user;
}

// --- Two-step verification at sign-in ---

/** On, by authenticator app (has a secret) or by emailed codes. */
export const twoFactorEnabled = (user: User) =>
  Boolean(user.totpEnabledAt && (user.twoFactorMethod === "email" || user.totpSecret));

/**
 * Password was right; remember that for a few minutes while we ask for the code. Accounts that
 * get codes by email are sent one now (the verify page can send another).
 */
export async function startTwoFactor(user: User, next: string, remember = false) {
  const token = await signTwoFactorTicket({ sub: user.id, v: user.sessionVersion, next, rm: remember });
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.set(TWO_FACTOR_COOKIE, token, { ...cookieBase, maxAge: TWO_FACTOR_MINUTES * 60 });
  if (user.twoFactorMethod === "email") {
    // A failure here isn't fatal: the verify page shows "Send a new code".
    const sent = await sendEmailCode(user);
    if (!sent.ok) reportError("2fa email code", new Error(sent.error));
  }
}

/** The user waiting to enter their code, or null if there's no valid ticket. */
export async function getTwoFactorUser(): Promise<{ user: User; next: string; remember: boolean } | null> {
  const ticket = await readTwoFactorTicket((await cookies()).get(TWO_FACTOR_COOKIE)?.value);
  if (!ticket) return null;
  const [user] = await db().select().from(users).where(eq(users.id, ticket.sub));
  if (!user || user.status !== "active" || user.sessionVersion !== ticket.v || !twoFactorEnabled(user)) return null;
  return { user, next: ticket.next, remember: !!ticket.rm };
}

/** The signed-in, active user, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const [user] = await db().select().from(users).where(eq(users.id, session.sub));
  if (!user || user.status !== "active") return null;
  // Signed out everywhere since this cookie was issued (e.g. password changed).
  if ((session.v ?? 0) !== user.sessionVersion) return null;
  return user;
});

/** Signed in and active, without the 2FA-required check. Only for the account page, where 2FA is set up. */
export async function requireSignedIn(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Where people go to set up 2FA when it's required: a guided QR-code screen. */
export const TWO_FACTOR_SETUP_PATH = "/setup-2fa";

/**
 * True when this user must set up 2FA before using the portal: every account created since 2FA
 * onboarding, plus any role that Studio → Security requires it for.
 */
export async function twoFactorSetupRequired(user: User): Promise<boolean> {
  if (twoFactorEnabled(user)) return false;
  if (user.twoFactorRequired) return true;
  const policy = await getSecuritySettings();
  return isAdmin(user) ? policy.requireTwoFactorAdmins : policy.requireTwoFactorDealers;
}

/** Signed in and meeting the security policy; otherwise sent to sign in or to set up 2FA. */
export async function requireUser(): Promise<User> {
  const user = await requireSignedIn();
  if (await twoFactorSetupRequired(user)) redirect(TWO_FACTOR_SETUP_PATH);
  return user;
}

/** For API routes: the user only if they meet the security policy, else null (→ 401). */
export async function getApiUser(): Promise<User | null> {
  const user = await getCurrentUser();
  if (!user || (await twoFactorSetupRequired(user))) return null;
  return user;
}

export function isAdmin(user: User) {
  return isAdminRole(user.role);
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (!isAdmin(user)) redirect("/inventory");
  return user;
}

/** An admin with this capability (src/lib/auth/roles.ts); anyone else goes to the admin home. */
export async function requireCapability(cap: Capability): Promise<User> {
  const user = await requireAdmin();
  if (!can(user, cap)) redirect("/admin");
  return user;
}

// --- Passwords and one-time setup links ---

export const MIN_PASSWORD_LENGTH = 10;

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const SETUP_LINK_TTL_MS = 7 * 864e5;
export const RESET_LINK_TTL_MS = 60 * 60 * 1000;

/**
 * Create a one-time link token. Only its hash is stored, and issuing a new one
 * invalidates any older link. Setup links last 7 days; reset links 1 hour.
 */
export async function issueSetupToken(userId: string, ttlMs = SETUP_LINK_TTL_MS): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db()
    .update(users)
    .set({ setupTokenHash: sha256(token), setupTokenExpires: new Date(Date.now() + ttlMs) })
    .where(eq(users.id, userId));
  return token;
}

export async function findUserBySetupToken(token: string): Promise<User | null> {
  const [user] = await db().select().from(users).where(eq(users.setupTokenHash, sha256(token)));
  if (!user || !user.setupTokenExpires || user.setupTokenExpires < new Date()) return null;
  return user;
}

/** Dealers can't order once their FFL (or, for NFA items, SOT) has expired. */
export function licenseProblems(user: User): string[] {
  const today = new Date().toISOString().slice(0, 10);
  const problems: string[] = [];
  if (user.role === "dealer") {
    if (!user.fflNumber) problems.push("No FFL on file.");
    else if (user.fflExpires && user.fflExpires < today) problems.push("Your FFL on file has expired.");
  }
  return problems;
}

/**
 * May this dealer order NFA items? A verified, current SOT; or, for a dealer still pending
 * approval, the current SOT they sent with their request: their orders are held until an admin
 * checks it and approves them (src/lib/dealer-accounts.ts).
 */
export function hasCurrentSot(user: User): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (isPendingDealer(user)) return Boolean(user.sotExpires && user.sotExpires >= today);
  return user.sotVerified && (!user.sotExpires || user.sotExpires >= today);
}
