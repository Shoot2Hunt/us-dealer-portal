import "server-only";
import { and, count, eq, type SQL } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { dealerBroadcast } from "@/lib/email-templates";
import type { BroadcastKind } from "@/lib/broadcast-kinds";

/**
 * Staff emails to dealers (Admin → Email dealers). Who gets one follows the dealer's choices
 * on Account → Notifications: announcements and maintenance notices go to dealers with
 * announcements on, promotions only to dealers who opted in, and policy updates to every
 * active dealer (they can't be turned off). Each dealer gets their own copy, so addresses
 * are never shared.
 */

function audience(kind: BroadcastKind): SQL | undefined {
  const base = and(eq(users.role, "dealer"), eq(users.status, "active"));
  if (kind === "promotion") return and(base, eq(users.notifyPromotions, true));
  if (kind === "announcement" || kind === "maintenance") return and(base, eq(users.notifyAnnouncements, true));
  return base;
}

/** How many dealers each kind of email would reach. */
export async function broadcastCounts(): Promise<Record<BroadcastKind, number>> {
  const n = (kind: BroadcastKind) =>
    db()
      .select({ n: count() })
      .from(users)
      .where(audience(kind))
      .then((r) => r[0]?.n ?? 0);
  const [announcement, promotion, policy] = await Promise.all([n("announcement"), n("promotion"), n("policy")]);
  return { announcement, maintenance: announcement, promotion, policy };
}

export async function broadcastRecipients(kind: BroadcastKind): Promise<string[]> {
  const rows = await db().select({ email: users.email }).from(users).where(audience(kind));
  return [...new Set(rows.map((r) => r.email.toLowerCase()))];
}

export type Broadcast = { kind: BroadcastKind; subject: string; message: string; link?: { label: string; url: string } | null };

/** A link typed by staff: a full http(s) URL, or a portal path like /inventory. Anything else is refused. */
export function broadcastLinkUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (s.startsWith("/") && !s.startsWith("//")) return appUrl(s);
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Send to a list of addresses, a few at a time. Returns how many failed. */
export async function sendBroadcast(b: Broadcast, to: string[]): Promise<{ sent: number; failed: number }> {
  const email = await dealerBroadcast(b);
  let failed = 0;
  for (let i = 0; i < to.length; i += 10) {
    const results = await Promise.all(to.slice(i, i + 10).map((addr) => sendEmail({ kind: `broadcast.${b.kind}`, to: addr, ...email })));
    failed += results.filter((r) => !r.ok).length;
  }
  return { sent: to.length - failed, failed };
}
