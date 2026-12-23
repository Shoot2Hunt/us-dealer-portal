import "server-only";

/**
 * The footer's newsletter signup, posted to the Mailchimp audience from the server. The page
 * itself can't post to Mailchimp: the site's CSP only lets forms post to this site
 * (next.config.ts, form-action 'self'), and Mailchimp's embed needs jQuery scripts besides.
 * These ids come from Mailchimp's embed code (Audience → Signup forms → Embedded forms).
 */
const MAILCHIMP = {
  host: "https://unknownmunitions.us3.list-manage.com",
  u: "d556d65fb80ec50ae93fd2aaf",
  id: "5bebac2f4a",
  fId: "009f3fe2f0",
};

export type MailchimpResult = { ok: true; already: boolean; message?: string } | { ok: false; message: string };

/** Mailchimp's messages carry HTML links and a "0 - " field prefix; keep plain text. */
const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/^\d+\s*-\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

export async function subscribeToMailchimp(email: string): Promise<MailchimpResult> {
  const params = new URLSearchParams({ u: MAILCHIMP.u, id: MAILCHIMP.id, f_id: MAILCHIMP.fId, EMAIL: email, c: "cb" });
  // Mailchimp's bot trap: must be sent, and empty.
  params.set(`b_${MAILCHIMP.u}_${MAILCHIMP.id}`, "");
  const res = await fetch(`${MAILCHIMP.host}/subscribe/post-json?${params}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Mailchimp answered ${res.status}`);
  // JSONP: cb({"result":"success","msg":"…"})
  const text = await res.text();
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  const body = JSON.parse(json) as { result?: string; msg?: string };
  const msg = plain(body.msg ?? "");
  // e.g. "Almost finished... We need to confirm your email address." with double opt-in.
  if (body.result === "success") return { ok: true, already: false, message: msg || undefined };
  if (/already subscribed/i.test(msg)) return { ok: true, already: true };
  if (/too many/i.test(msg)) return { ok: false, message: "Too many signup attempts for this email. Please try again later." };
  return { ok: false, message: msg || "Mailchimp couldn't add that email. Please check it and try again." };
}
