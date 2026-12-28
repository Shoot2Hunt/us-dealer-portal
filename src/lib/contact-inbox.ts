import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, max } from "drizzle-orm";
import type { Values } from "@/lib/admin-data/defs";
import { BRANDING } from "@/lib/branding";
import type { LatestReply, ThreadReply } from "@/lib/contact-reply-shared";
import { contactMessages, contactReplies, db } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/email";
import { reportError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

/**
 * Answers people email back after a reply from Admin → Messages. Each reply's Reply-To is an
 * address of our own naming the message, signed so nobody can make one up. Mailgun receives
 * what's sent there and posts it to /api/webhooks/mailgun, which saves it here.
 */

const signingKey = () => process.env.MAILGUN_WEBHOOK_SIGNING_KEY?.trim() ?? "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_TEXT = 50_000;

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const addressCode = (messageId: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "").update(`contact-reply|${messageId}`).digest("hex").slice(0, 20);

/** Where answers about this message should be sent, or null when the portal can't receive email. */
export function replyAddress(messageId: string): string | null {
  const domain = process.env.MAILGUN_DOMAIN?.trim();
  // Email names are limited to 64 characters and may lose their capitals, so only our own ids fit.
  if (!domain || !signingKey() || !process.env.SESSION_SECRET || !UUID.test(messageId)) return null;
  return `reply+${messageId}.${addressCode(messageId)}@${domain}`;
}

/** The message a reply address belongs to, or null when we didn't issue it. */
export function messageIdFrom(recipient: string): string | null {
  const m = /^\s*reply\+([0-9a-f-]{36})\.([0-9a-f]{20})@/i.exec(recipient);
  const id = m?.[1]!.toLowerCase();
  return id && UUID.test(id) && process.env.SESSION_SECRET && same(m![2]!.toLowerCase(), addressCode(id)) ? id : null;
}

/** Mailgun signs hex(HMAC-SHA256(timestamp + token, signing key)). It retries for 8 hours, so a day is allowed. */
export function verifyMailgunSignature(p: { timestamp: string; token: string; signature: string }, now = Date.now()): boolean {
  const key = signingKey();
  if (!key || !p.token || !(Math.abs(now / 1000 - Number(p.timestamp)) < 86_400)) return false;
  return same(p.signature, createHmac("sha256", key).update(p.timestamp + p.token).digest("hex"));
}

export type InboundEmail = { fromEmail: string; subject: string; text: string; attachments: string[]; auto: boolean; emailKey: string };

/** The parts of Mailgun's post that we keep. */
export function parseInbound(form: FormData): InboundEmail {
  const str = (k: string) => {
    const v = form.get(k);
    // Postgres can't store NUL characters.
    return typeof v === "string" ? v.replace(/\0/g, "") : "";
  };
  const json = (k: string): unknown => {
    try {
      return JSON.parse(str(k));
    } catch {
      return null;
    }
  };
  const headers = new Map<string, string>();
  const list = json("message-headers");
  if (Array.isArray(list)) for (const h of list) if (Array.isArray(h) && typeof h[0] === "string") headers.set(h[0].toLowerCase(), String(h[1]));

  const from = str("from");
  const files = json("attachments");
  const attachments = [
    ...(Array.isArray(files) ? files.map((f: { name?: unknown } | null) => String(f?.name || "Unnamed file")) : []),
    ...[...form.values()].filter((v) => typeof v !== "string").map((f) => f.name || "Unnamed file"),
  ].slice(0, 20).map((n) => n.replace(/\0/g, "").slice(0, 200));
  // Without the earlier emails quoted under it, when Mailgun could tell them apart.
  const text = (str("stripped-text").trim() || str("body-plain").trim()).replace(/\r\n?/g, "\n");
  const automatic = headers.get("auto-submitted");
  return {
    fromEmail: (/<([^<>]+)>\s*$/.exec(from)?.[1] ?? (from || str("sender"))).trim().slice(0, 320),
    subject: (str("subject").replace(/\s+/g, " ").trim() || "(no subject)").slice(0, 300),
    text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…` : text || "(no text)",
    attachments,
    auto: (!!automatic && automatic.trim().toLowerCase() !== "no") || headers.has("x-autoreply") || /^auto_reply$/i.test(headers.get("precedence") ?? ""),
    emailKey: createHash("sha256").update(headers.get("message-id") || [from, str("recipient"), headers.get("date") ?? str("timestamp"), str("body-plain")].join("|")).digest("hex"),
  };
}

/** Save an answer, mark its message New again and tell staff. Throws if it can't be saved, so Mailgun tries again. */
export async function saveInbound(messageId: string, email: InboundEmail): Promise<void> {
  const limit = await rateLimit(`contact-inbound:${messageId}`, 60, 60);
  if (!limit.ok) return;
  const now = new Date();
  // Together, so a retry never finds the answer saved but its message still marked as dealt with.
  const insert = db().insert(contactReplies).values({ ...email, messageId }).onConflictDoNothing({ target: contactReplies.emailKey }).returning({ id: contactReplies.id });
  const reopen = db().update(contactMessages).set({ status: "new", updatedAt: now }).where(eq(contactMessages.id, messageId));
  const [added] = email.auto ? [await insert] : await db().batch([insert, reopen]);
  if (!added.length || email.auto) return;

  try {
    const [msg] = await db().select({ name: contactMessages.name }).from(contactMessages).where(eq(contactMessages.id, messageId));
    const who = msg?.name || email.fromEmail;
    await sendEmail({
      to: BRANDING.contactReplyTo || BRANDING.staffEmail,
      kind: "contact.inbound",
      subject: `${who} replied to your message`,
      text: [`${who} <${email.fromEmail}> wrote:`, "", email.text.slice(0, 5000), "", msg ? `Answer it in the portal: ${appUrl(`/admin/messages/${messageId}`)}` : "Their original message was deleted. It may still be in the portal's Trash."].join("\n"),
    });
  } catch (err) {
    reportError("contact reply notice", err, { messageId });
  }
}

/** Before the table has been added to the database, there are simply no answers yet. */
async function ifReady<T>(run: () => Promise<T>, none: T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const code = (e: unknown) => (e as { code?: unknown } | null)?.code;
    if (code(err) === "42P01" || code((err as { cause?: unknown }).cause) === "42P01") return none;
    throw err;
  }
}

export const inboundReplies = (messageId: string): Promise<ThreadReply[]> =>
  ifReady(async () => {
    const rows = await db().select().from(contactReplies).where(eq(contactReplies.messageId, messageId)).orderBy(asc(contactReplies.id));
    return rows.map((r) => ({ id: `received-${r.id}`, at: r.receivedAt.toISOString(), by: r.fromEmail, subject: r.subject, text: r.text, status: "received", attachments: r.attachments, auto: r.auto }));
  }, []);

/** The newest answer someone wrote, for the pop-up. */
export const latestReply = (): Promise<LatestReply | null> =>
  ifReady(async () => {
    const [r] = await db()
      .select({ id: contactReplies.id, messageId: contactReplies.messageId, name: contactMessages.name, text: contactReplies.text })
      .from(contactReplies)
      .innerJoin(contactMessages, eq(contactMessages.id, contactReplies.messageId))
      .where(eq(contactReplies.auto, false))
      .orderBy(desc(contactReplies.id))
      .limit(1);
    return r ? { ...r, text: r.text.replace(/\s+/g, " ").slice(0, 100) } : null;
  }, null);

/** The Messages list with each one's last answer, and those with the latest news first. */
export async function withLatestReply(records: Values[]): Promise<Values[]> {
  const ids = records.map((r) => String(r.id));
  if (!ids.length) return records;
  const rows = await ifReady(
    () => db().select({ id: contactReplies.messageId, at: max(contactReplies.receivedAt) }).from(contactReplies).where(and(eq(contactReplies.auto, false), inArray(contactReplies.messageId, ids))).groupBy(contactReplies.messageId),
    [],
  );
  const last = new Map(rows.map((r) => [r.id, r.at?.toISOString()]));
  const news = (r: Values) => String(r.lastReplyAt ?? r.submittedAt ?? "");
  return records.map((r): Values => ({ ...r, lastReplyAt: last.get(String(r.id)) ?? null })).sort((a, b) => news(b).localeCompare(news(a)));
}
