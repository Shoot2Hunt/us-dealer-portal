import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { accessLog, db, type User } from "@/lib/db";
import { reportError } from "@/lib/errors";
import { sendEmail } from "@/lib/email";
import { accountLocked, newSignIn } from "@/lib/email-templates";

export type AccessEvent = "sign_in" | "sign_in_failed" | "locked_out" | "two_factor_failed" | "sign_out" | "email_change_requested" | "email_changed";

/** A device is "known" if it signed in to this account within this many days. */
const KNOWN_DAYS = 90;

type Where = { ip: string | null; userAgent: string | null; country: string | null };

async function requestInfo(): Promise<Where> {
  const h = await headers();
  const country = h.get("x-vercel-ip-country");
  return {
    ip: (h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null)?.slice(0, 64) ?? null,
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
  };
}

/**
 * Record sign-in activity for Admin → Settings → Access log and the user's own Login & security
 * page. Never throws: a failed write is reported, but must not block anyone from signing in or out.
 */
export async function logAccess(event: AccessEvent, who: { userId?: string | null; email?: string | null }) {
  try {
    await db().insert(accessLog).values({ event, userId: who.userId ?? null, email: who.email?.slice(0, 254) ?? null, ...(await requestInfo()) });
  } catch (err) {
    reportError("access log", err, { event });
  }
}

/**
 * A successful sign-in: logged, and emailed to the user when it's from a browser or network not
 * seen on their account in the last 90 days (Login alerts → New sign-in). Not for the very first
 * sign-in, which has nothing to compare with.
 */
export async function logSignIn(user: User) {
  try {
    const where = await requestInfo();
    const since = new Date(Date.now() - KNOWN_DAYS * 864e5);
    const [seen] = user.alertNewSignIn
      ? await db()
          .select({
            any: sql<number>`count(*)`,
            // Same browser, and the same network or country.
            known: sql<number>`count(*) filter (where ${accessLog.userAgent} is not distinct from ${where.userAgent} and (${accessLog.ip} is not distinct from ${where.ip} or (${accessLog.country} is not null and ${accessLog.country} = ${where.country})))`,
          })
          .from(accessLog)
          .where(and(eq(accessLog.userId, user.id), eq(accessLog.event, "sign_in"), gte(accessLog.createdAt, since)))
      : [];
    await db().insert(accessLog).values({ event: "sign_in", userId: user.id, email: user.email, ...where });
    if (seen && Number(seen.any) > 0 && Number(seen.known) === 0) {
      const when = new Date().toUTCString();
      after(async () =>
        sendEmail({ to: user.email, kind: "security.new_sign_in", ...(await newSignIn({ name: user.name, device: describeDevice(where.userAgent), where: describePlace(where), when })) }),
      );
    }
  } catch (err) {
    reportError("access log: sign-in", err);
  }
}

/** The account was just locked after failed sign-ins: logged, and emailed unless the user turned that off. */
export async function logLockout(user: User | undefined, email: string, minutes: number) {
  await logAccess("locked_out", { userId: user?.id, email });
  if (!user?.alertLockout) return;
  const where = await requestInfo().catch(() => ({ ip: null, userAgent: null, country: null }));
  after(async () => sendEmail({ to: user.email, kind: "security.locked", ...(await accountLocked({ name: user.name, minutes, where: describePlace(where) })) }));
}

/** The user's own recent activity, newest first. */
export async function recentActivity(userId: string, limit = 15) {
  return db()
    .select({ id: accessLog.id, event: accessLog.event, ip: accessLog.ip, userAgent: accessLog.userAgent, country: accessLog.country, createdAt: accessLog.createdAt })
    .from(accessLog)
    .where(eq(accessLog.userId, userId))
    .orderBy(desc(accessLog.createdAt))
    .limit(limit);
}

/** "Chrome on Windows" from a user-agent string. */
export function describeDevice(ua: string | null): string {
  if (!ua) return "Unknown device";
  const name = /edg\//i.test(ua) ? "Edge" : /opr\//i.test(ua) ? "Opera" : /firefox\//i.test(ua) ? "Firefox" : /chrome\//i.test(ua) ? "Chrome" : /safari\//i.test(ua) ? "Safari" : "Browser";
  const os = /iphone/i.test(ua) ? "iPhone" : /ipad/i.test(ua) ? "iPad" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "Mac" : /linux/i.test(ua) ? "Linux" : "";
  return os ? `${name} on ${os}` : name;
}

/** "United States (203.0.113.4)", from what the hosting provider tells us. */
export function describePlace(w: { ip: string | null; country: string | null }): string {
  const country = w.country ? (new Intl.DisplayNames(["en"], { type: "region" }).of(w.country) ?? w.country) : null;
  return [country, w.ip && (country ? `(${w.ip})` : w.ip)].filter(Boolean).join(" ") || "Unknown location";
}
