"use server";

import { checkCaptcha } from "@/lib/recaptcha";
import { headers } from "next/headers";
import { sign, stampAge } from "./stamp";
import { z } from "zod";
import { emailField } from "@/lib/email-address";
import { phoneField } from "@/lib/phone";
import { getCurrentUser } from "@/lib/auth/session";
import { CONTACT_TOPICS } from "@/lib/contact";
import { adminNotifyEmails, appUrl, sendEmail } from "@/lib/email";
import { reportError } from "@/lib/errors";
import { getSiteSettings } from "@/sanity/content";
import { randomUUID } from "node:crypto";
import { and, count, eq, gt } from "drizzle-orm";
import { contactMessages, db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";

export type ContactState = { ok?: boolean; error?: string; /** The field the error is about, when it's about one. */ field?: string } | undefined;

/** At most this many messages per network per hour. */
const HOURLY_LIMIT = 5;
/** Real people take longer than this to fill in the form; bots usually don't. */
const MIN_FILL_MS = 3000;
const MAX_FORM_AGE_MS = 24 * 60 * 60 * 1000;

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(100),
  email: emailField,
  company: z.string().trim().max(120).optional(),
  phone: phoneField,
  topic: z.enum(CONTACT_TOPICS.map((t) => t.value) as [string, ...string[]]),
  message: z.string().trim().min(10, "Tell us a little more (at least 10 characters)").max(5000, "Keep it under 5,000 characters"),
});

export async function sendContactMessage(_: ContactState, form: FormData): Promise<ContactState> {
  // Honeypot: a field people never see. Anything in it means a bot; pretend it worked.
  if (String(form.get("website") ?? "")) return { ok: true };
  const age = stampAge(String(form.get("stamp") ?? ""));
  if (age === null || age > MAX_FORM_AGE_MS) return { error: "This form expired. Please reload the page and try again." };
  if (age < MIN_FILL_MS) return { ok: true };
  const bot = await checkCaptcha("contact", form);
  if (bot) return { error: bot };

  const parsed = schema.safeParse({
    name: form.get("name"),
    email: form.get("email"),
    company: form.get("company") || undefined,
    phone: form.get("phone") || undefined,
    topic: form.get("topic"),
    message: form.get("message"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.message ?? "Check the form and try again.", field: issue?.path[0]?.toString() };
  }
  const m = parsed.data;

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const ipHash = sign(`ip|${ip}`).slice(0, 24);
  // Shared limiter first; the count of saved messages below is a second check.
  const limit = await rateLimit(`contact:${ipHash}`, HOURLY_LIMIT, 60);
  if (!limit.ok) return { error: "You've sent several messages recently. Please wait a while, or email us directly." };
  const [user, settings] = await Promise.all([getCurrentUser(), getSiteSettings()]);

  // Saved in Postgres (Studio → Inbox), never in Sanity: the Sanity dataset is public.
  let saved: { id: string; number: number } | null = null;
  try {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const [recent] = await db()
      .select({ n: count() })
      .from(contactMessages)
      .where(and(eq(contactMessages.ipHash, ipHash), gt(contactMessages.submittedAt, since)));
    if ((recent?.n ?? 0) >= HOURLY_LIMIT) return { error: "You've sent several messages recently. Please wait a while, or email us directly." };
    const [row] = await db().insert(contactMessages).values({
      id: randomUUID(),
      status: "new",
      name: m.name,
      email: m.email,
      company: m.company ?? null,
      phone: m.phone ?? null,
      topic: m.topic,
      message: m.message,
      isDealer: Boolean(user),
      page: "/contact",
      ipHash,
    }).returning({ id: contactMessages.id, number: contactMessages.number });
    saved = row ?? null;
  } catch (err) {
    reportError("contact form save", err);
  }

  // Email whoever handles messages, even if saving failed.
  const to = await adminNotifyEmails();
  let emailed = false;
  if (to.length) {
    const topic = CONTACT_TOPICS.find((t) => t.value === m.topic)?.title ?? m.topic;
    const result = await sendEmail({
      to,
      kind: "contact.message",
      replyTo: m.email,
      // Shows as "Jane Smith via Dealer Portal"; Reply goes to their address (replyTo).
      fromName: m.company ? `${m.name} (${m.company})` : m.name,
      subject: `Contact form${saved ? ` #${saved.number}` : ""}: ${topic} from ${m.name}`,
      text: [
        `${m.name} <${m.email}>${m.company ? ` · ${m.company}` : ""}${m.phone ? ` · ${m.phone}` : ""}`,
        user ? `Signed-in ${user.role === "dealer" ? "dealer" : "admin"} account.` : "Not signed in.",
        `Topic: ${topic}`,
        "",
        m.message,
        "",
        saved ? `Manage it in the portal: ${appUrl(`/admin/messages/${saved.id}`)}` : "",
      ].join("\n"),
    }).catch((err) => {
      reportError("contact form email", err);
      return { ok: false as const };
    });
    emailed = result.ok;
  }

  if (!saved && !emailed) {
    reportError("contact form", "Message could not be saved or emailed: check DATABASE_URL and the email provider");
    return { error: `We couldn't send your message right now.${settings.supportEmail ? ` Please email ${settings.supportEmail} instead.` : " Please try again later."}` };
  }
  return { ok: true };
}
