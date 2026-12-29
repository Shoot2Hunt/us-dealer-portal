import "server-only";
import { eq } from "drizzle-orm";
import { db, emailLog } from "@/lib/db";
import type { LoggedReply } from "@/lib/db/schema";
import { BRANDING } from "@/lib/branding";
import { errorMessage, reportError } from "@/lib/errors";

export type EmailMessage = {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  /** Where replies go (usually the support address from Sanity). */
  replyTo?: string;
  /** The name mail apps show for replyTo in place of the bare address. */
  replyToName?: string;
  /**
   * Who the email is on behalf of, shown as the sender's name: "Jane Smith via Dealer Portal".
   * Only the name changes; the address stays EMAIL_FROM's, because sending as someone else's
   * address (e.g. their gmail.com) fails SPF/DMARC and lands in spam or bounces. Pair it with
   * replyTo so Reply goes to that person.
   */
  fromName?: string;
  /** Short label for the email log, e.g. "password.reset". */
  kind?: string;
  /** Contains a password link: don't store the body, and never resend it as-is. */
  sensitive?: boolean;
  /** For answers to contact messages: kept in the email log, never sent (src/lib/contact-replies.ts). */
  reply?: LoggedReply;
};

export type EmailResult = { ok: true; id?: string } | { ok: false; error: string };

const MAX_ATTEMPTS = 3;
/** A single plain address: no spaces, angle brackets, commas or line breaks. */
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Delivery = { status: "sent" | "failed" | "logged"; attempts: number; providerId?: string; error?: string };

type OutgoingMessage = Pick<EmailMessage, "subject" | "text" | "html" | "replyTo" | "replyToName" | "fromName">;

/**
 * A display name reduced to plain text (no quotes, angle brackets, @ or line breaks) so it
 * can't add a header or pass itself off as a different address.
 */
const displayName = (name?: string) => name?.replace(/[\r\n\t"<>@\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

/** The Reply-To header: the address, with its name when it has one. */
function replyToHeader(msg: Pick<EmailMessage, "replyTo" | "replyToName">): string | undefined {
  const name = displayName(msg.replyToName);
  return msg.replyTo && name ? `"${name}" <${msg.replyTo}>` : msg.replyTo || undefined;
}

/** The From header: EMAIL_FROM as-is, or with `fromName` as the display name. */
function fromHeader(defaultFrom: string, fromName?: string): string {
  const name = displayName(fromName);
  if (!name) return defaultFrom;
  const m = defaultFrom.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  const address = m ? m[2]! : defaultFrom.trim();
  const sender = (m?.[1] ?? "").replace(/^"|"$/g, "").trim() || "Dealer Portal";
  return `"${name} via ${sender}" <${address}>`;
}

/**
 * The configured email provider. Mailgun when MAILGUN_API_KEY and MAILGUN_DOMAIN are set
 * (MAILGUN_REGION=eu for EU accounts), else Resend with RESEND_API_KEY, else none.
 */
export function emailProvider(): { name: "mailgun" | "resend"; request: (to: string[], msg: OutgoingMessage) => Request } | null {
  const mgKey = process.env.MAILGUN_API_KEY?.trim();
  const mgDomain = process.env.MAILGUN_DOMAIN?.trim();
  if (mgKey && mgDomain) {
    const host = process.env.MAILGUN_REGION?.trim().toLowerCase() === "eu" ? "api.eu.mailgun.net" : "api.mailgun.net";
    const from = process.env.EMAIL_FROM?.trim() || `Dealer Portal <no-reply@${mgDomain}>`;
    return {
      name: "mailgun",
      request: (to, msg) => {
        const body = new URLSearchParams({ from: fromHeader(from, msg.fromName), subject: msg.subject, text: msg.text });
        for (const addr of to) body.append("to", addr);
        if (msg.html) body.set("html", msg.html);
        const replyTo = replyToHeader(msg);
        if (replyTo) body.set("h:Reply-To", replyTo);
        return new Request(`https://${host}/v3/${encodeURIComponent(mgDomain)}/messages`, {
          method: "POST",
          headers: { Authorization: `Basic ${Buffer.from(`api:${mgKey}`).toString("base64")}` },
          body,
        });
      },
    };
  }
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    return {
      name: "resend",
      request: (to, msg) =>
        new Request("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: fromHeader(process.env.EMAIL_FROM ?? "Dealer Portal <no-reply@example.com>", msg.fromName),
            to,
            subject: msg.subject,
            text: msg.text,
            html: msg.html,
            reply_to: replyToHeader(msg),
          }),
        }),
    };
  }
  return null;
}

/** Talk to the provider, retrying network errors, rate limits and 5xx responses. */
async function deliver(to: string[], msg: OutgoingMessage): Promise<Delivery> {
  const provider = emailProvider();
  if (!provider) {
    if (process.env.NODE_ENV === "production") {
      return { status: "failed", attempts: 0, error: "No email provider is set up (MAILGUN_API_KEY + MAILGUN_DOMAIN, or RESEND_API_KEY), so no email can be sent." };
    }
    console.log(`[email] (not sent: no email provider set up) from=${fromHeader(process.env.EMAIL_FROM ?? "Dealer Portal <no-reply@example.com>", msg.fromName)} to=${to.join(", ")} subject=${msg.subject}\n${msg.text}`);
    return { status: "logged", attempts: 0 };
  }

  let error = "Unknown error";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      // A fresh request each attempt: a request body can only be sent once.
      const res = await fetch(provider.request(to, msg), { signal: AbortSignal.timeout(10_000) });
      if (res.ok) {
        const json = (await res.json().catch(() => ({}))) as { id?: string };
        return { status: "sent", attempts: attempt, providerId: json.id };
      }
      error = `${provider.name === "mailgun" ? "Mailgun" : "Resend"} returned ${res.status}: ${(await res.text().catch(() => "")).slice(0, 500)}`;
      // 4xx other than rate limiting means the message itself is wrong; retrying won't help.
      if (res.status < 500 && res.status !== 429) return { status: "failed", attempts: attempt, error };
    } catch (err) {
      error = `Could not reach the email provider: ${errorMessage(err)}`;
    }
    if (attempt < MAX_ATTEMPTS) await sleep(500 * 3 ** (attempt - 1));
  }
  return { status: "failed", attempts: MAX_ATTEMPTS, error };
}

/**
 * Send an email. Never throws: a failed email must not break signup, approval
 * or checkout. Every attempt is recorded in email_log and failures show up on
 * /admin/emails, where they can be retried.
 */
export async function sendEmail(input: EmailMessage): Promise<EmailResult> {
  // Header hygiene for anything built from user input (names, company, contact form):
  // no line breaks in the subject (SMTP header injection), and only real addresses.
  const msg: EmailMessage = {
    ...input,
    subject: input.subject.replace(/[\r\n\t]+/g, " ").trim().slice(0, 250),
    replyTo: input.replyTo && EMAIL.test(input.replyTo.trim()) ? input.replyTo.trim() : undefined,
  };
  const to = (Array.isArray(msg.to) ? msg.to : [msg.to]).map((s) => s.trim()).filter((s) => EMAIL.test(s));
  if (!to.length) return { ok: false, error: "No valid recipients" };

  let result: Delivery;
  try {
    result = await deliver(to, msg);
  } catch (err) {
    result = { status: "failed", attempts: 0, error: errorMessage(err) };
  }
  if (result.status === "failed") reportError(`email ${msg.kind ?? "general"}`, result.error, { to, subject: msg.subject });

  try {
    await db().insert(emailLog).values({
      kind: msg.kind ?? "general",
      to,
      subject: msg.subject,
      status: result.status,
      attempts: result.attempts,
      providerId: result.providerId,
      error: result.error,
      body: msg.sensitive ? null : { text: msg.text, html: msg.html, replyTo: msg.replyTo, replyToName: msg.replyToName, fromName: msg.fromName, reply: msg.reply },
    });
  } catch (err) {
    // Logging must never be the reason an email "fails".
    reportError("email log insert", err);
  }

  return result.status === "failed" ? { ok: false, error: result.error ?? "Send failed" } : { ok: true, id: result.providerId };
}

/** Re-send a logged email exactly as it was. Used by the Retry button on /admin/emails. */
export async function resendLoggedEmail(id: number): Promise<EmailResult> {
  const [row] = await db().select().from(emailLog).where(eq(emailLog.id, id));
  if (!row) return { ok: false, error: "Email not found" };
  if (!row.body) return { ok: false, error: "This email held a password link. Send a fresh link from the Dealers page instead." };
  const result = await deliver(row.to, { subject: row.subject, ...row.body });
  await db()
    .update(emailLog)
    .set({ status: result.status, attempts: row.attempts + result.attempts, providerId: result.providerId ?? row.providerId, error: result.error ?? null, updatedAt: new Date() })
    .where(eq(emailLog.id, id));
  return result.status === "failed" ? { ok: false, error: result.error ?? "Send failed" } : { ok: true, id: result.providerId };
}

/**
 * Absolute link to the portal, for emails. APP_URL wins (set it in Vercel to your domain).
 * Without it, production uses the project's production domain (your custom domain when one
 * is assigned), never VERCEL_URL, which is the per-deployment *.vercel.app address.
 */
export function appUrl(path = "") {
  const vercelHost =
    process.env.VERCEL_ENV === "production" ? (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL) : process.env.VERCEL_URL;
  const base = process.env.APP_URL?.trim() || (vercelHost ? `https://${vercelHost}` : "http://localhost:3000");
  return `${base.replace(/\/$/, "")}${path}`;
}

/**
 * Absolute URL for an image in an email. Email apps fetch images from the internet, so a
 * localhost URL (emails sent from `npm run dev`) shows as broken. Set EMAIL_ASSET_URL to the
 * live site (e.g. https://dealers.example.com) to load images from there; otherwise appUrl.
 */
export function emailAssetUrl(path: string) {
  const base = process.env.EMAIL_ASSET_URL?.trim();
  return base ? `${base.replace(/\/$/, "")}${path}` : appUrl(path);
}

/**
 * Who gets staff alerts (orders that need approval, payment and sync problems, contact form
 * messages): always BRANDING.staffEmail. Access requests go to BRANDING.accessRequestEmail.
 */
export async function adminNotifyEmails(): Promise<string[]> {
  return [BRANDING.staffEmail];
}
