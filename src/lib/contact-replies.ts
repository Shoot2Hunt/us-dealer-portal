import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { contactMessages as def } from "@/lib/admin-data/defs";
import { getRecord, updateRecord } from "@/lib/admin-data/server";
import { audit } from "@/lib/audit";
import { BRANDING } from "@/lib/branding";
import { inboundReplies, replyAddress } from "@/lib/contact-inbox";
import { checkReply, type ThreadReply } from "@/lib/contact-reply-shared";
import { db, emailLog, type User } from "@/lib/db";
import { emailProvider, sendEmail } from "@/lib/email";
import { contactReply } from "@/lib/email-templates";
import { reportError } from "@/lib/errors";
import { rateLimit } from "@/lib/rate-limit";

const KIND = "contact.reply";

/** The conversation after one message, oldest first: replies sent from the portal (kept in the email log) and what came back. */
export async function listReplies(messageId: string): Promise<ThreadReply[]> {
  const [sent, received] = await Promise.all([sentReplies(messageId), inboundReplies(messageId)]);
  return [...sent, ...received].sort((a, b) => a.at.localeCompare(b.at));
}

async function sentReplies(messageId: string): Promise<ThreadReply[]> {
  const rows = await db()
    .select({ id: emailLog.id, at: emailLog.createdAt, subject: emailLog.subject, status: emailLog.status, body: emailLog.body })
    .from(emailLog)
    .where(and(eq(emailLog.kind, KIND), sql`${emailLog.body}->'reply'->>'messageId' = ${messageId}`))
    .orderBy(asc(emailLog.createdAt));
  return rows.map((r) => ({ id: `sent-${r.id}`, at: r.at.toISOString(), subject: r.subject, status: r.status, text: r.body?.reply?.text ?? "", by: r.body?.reply?.by ?? "" }));
}

export type ReplyResult = { ok: true; message: string } | { ok: false; status: 400 | 404 | 429 | 502; error: string; errors?: Record<string, string> };

/**
 * Email an answer to someone who used the contact form. It only ever goes to the address saved
 * with their message. Once it's sent, a new message moves to "In progress", or to "Resolved" if asked.
 */
export async function replyToMessage(user: User, id: string, input: Record<string, unknown>): Promise<ReplyResult> {
  const { value, errors } = checkReply(input);
  if (Object.keys(errors).length) return { ok: false, status: 400, error: "Check the fields marked in red.", errors };
  const record = await getRecord(def, id);
  if (!record) return { ok: false, status: 404, error: "This message no longer exists." };
  if (typeof record.email !== "string" || !record.email) return { ok: false, status: 400, error: "This message has no email address to reply to." };

  const limit = await rateLimit(`contact-reply:${user.id}`, 30, 10);
  if (!limit.ok) return { ok: false, status: 429, error: `That's a lot of replies at once. Wait ${limit.retryMinutes} minute${limit.retryMinutes === 1 ? "" : "s"}, then try again.` };

  const mail = await contactReply({ subject: value.subject, message: value.message, original: String(record.message ?? "") });
  const sent = await sendEmail({ ...mail, replyTo: replyAddress(id) ?? (BRANDING.contactReplyTo || mail.replyTo), replyToName: `${BRANDING.brandName} Support`, to: record.email, kind: KIND, reply: { messageId: id, text: value.message, by: user.name || user.email } });
  await audit(user, "message.reply", `${def.key}:${id}`, { subject: value.subject, sent: sent.ok });
  if (!sent.ok) return { ok: false, status: 502, error: "The email couldn't be sent, so they haven't received it. Try again in a moment." };
  if (!emailProvider()) return { ok: true, message: "Not sent: this copy of the portal has no email provider set up." };

  // The email is on its way: a problem from here on mustn't look like it wasn't sent.
  const status = value.resolve ? "resolved" : record.status === "new" ? "in_progress" : record.status;
  if (status !== record.status) {
    const saved = await updateRecord(user, def, id, { status }).catch((err) => (reportError("contact reply status", err, { id }), null));
    if (!saved?.ok) return { ok: true, message: "Reply sent, but the status couldn't be changed. Set it below." };
  }
  return { ok: true, message: `Reply sent to ${record.email}.` };
}
