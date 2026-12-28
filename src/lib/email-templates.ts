import "server-only";
import { getSiteSettings, type SiteSettings } from "@/sanity/content";
import { appUrl, emailAssetUrl, type EmailMessage } from "@/lib/email";
import { BRANDING } from "@/lib/branding";
import { BROADCAST_KINDS, type BroadcastKind } from "@/lib/broadcast-kinds";
import { AUTO_DEBIT_METHODS, debitDaysAfterShip, NET30_DAYS } from "@/lib/payment-terms";

/**
 * Every email the portal sends is built here, with an HTML and a plain-text
 * version. Names, logo and support contact come from Sanity → Portal settings, else the
 * built-in branding (src/lib/branding.ts). Every email has the brand at the top and the
 * round logo, portal name and support email at the bottom.
 */

type Block =
  | { p: string }
  | { button: { label: string; url: string } }
  | { details: [string, string | null | undefined][] }
  | { list: string[] }
  | { note: string }
  | { quote: string };

type Template = Omit<EmailMessage, "to" | "kind" | "sensitive">;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const INK = "#16181d";
const MUTED = "#646a75";
const LINE = "#e3e5e8";
const PANEL = "#f6f7f8";
const ACCENT = "#b4532a";
const ACCENT_LIGHT = "#e0784a";

function render(s: SiteSettings, opts: { preheader: string; heading: string; blocks: Block[] }): Pick<Template, "html" | "text"> {
  const portal = s.portalName ?? "Dealer Portal";
  const support = [s.supportEmail, s.supportPhone].filter(Boolean).join(" · ");

  const htmlBlocks = opts.blocks
    .map((b) => {
      if ("p" in b) return `<p style="margin:0 0 16px;line-height:1.55">${esc(b.p).replace(/\n/g, "<br>")}</p>`;
      if ("note" in b) return `<p style="margin:0 0 16px;font-size:13px;color:${MUTED};line-height:1.5">${esc(b.note)}</p>`;
      if ("quote" in b) return `<blockquote style="margin:0 0 16px;padding:2px 0 2px 14px;border-left:3px solid ${LINE};font-size:14px;color:${MUTED};line-height:1.5">${esc(b.quote).replace(/\n/g, "<br>")}</blockquote>`;
      if ("list" in b) return `<ul style="margin:0 0 16px;padding-left:20px;line-height:1.6">${b.list.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
      if ("button" in b)
        return `<p style="margin:24px 0"><a href="${esc(b.button.url)}" style="display:inline-block;background:${INK};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:6px">${esc(b.button.label)}</a></p>
<p style="margin:0 0 16px;font-size:12px;color:${MUTED};word-break:break-all">Or paste this link into your browser: ${esc(b.button.url)}</p>`;
      const rows = b.details
        .filter(([, v]) => v)
        .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:${MUTED};vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(v!)}</td></tr>`)
        .join("");
      return `<table role="presentation" style="width:100%;border-collapse:collapse;background:${PANEL};border-radius:6px;margin:0 0 16px;font-size:14px"><tbody><tr><td style="padding:12px 16px"><table role="presentation" style="border-collapse:collapse">${rows}</table></td></tr></tbody></table>`;
    })
    .join("\n");

  // Top band: the logo uploaded in Studio (on a white chip, as in the portal header), else the
  // brand's light-on-dark wordmark. Images need absolute URLs; the alt text stands in when blocked.
  const logo = s.logoUrl
    ? `<span style="display:inline-block;background:#ffffff;border-radius:6px;padding:6px 10px"><img src="${esc(s.logoUrl)}" alt="${esc(BRANDING.brandName)}" height="40" style="display:block;height:40px;border:0"></span>`
    : `<img src="${esc(emailAssetUrl(BRANDING.emailWordmark))}" alt="${esc(BRANDING.brandName)}" width="220" height="48" style="display:block;margin:0 auto;width:220px;height:auto;border:0;color:#ffffff;font-size:22px;font-weight:700">`;
  const site = appUrl("");
  const contact = [
    s.supportEmail && `<a href="mailto:${esc(s.supportEmail)}" style="color:${ACCENT_LIGHT};text-decoration:none">${esc(s.supportEmail)}</a>`,
    s.supportPhone && `<span style="color:#ffffff">${esc(s.supportPhone)}</span>`,
  ].filter(Boolean).join(" &nbsp;·&nbsp; ");

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(opts.heading)}</title></head>
<body style="margin:0;background:${PANEL};font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK}">
<span style="display:none;max-height:0;overflow:hidden">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" style="border-collapse:collapse"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" style="max-width:560px;border-collapse:collapse">
<tr><td style="background:${INK};border-radius:8px 8px 0 0;border-bottom:3px solid ${ACCENT};padding:24px 28px 18px;text-align:center">
${logo}
<p style="margin:10px 0 0;font-size:11px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:#c9ccd2">Dealer Portal</p>
</td></tr>
<tr><td style="background:#ffffff;border:1px solid ${LINE};border-top:0;padding:28px 28px 12px;font-size:15px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${esc(opts.heading)}</h1>
${htmlBlocks}
</td></tr>
<tr><td style="background:${INK};border-radius:0 0 8px 8px;padding:22px 28px;text-align:center;font-size:13px;line-height:1.6;color:#c9ccd2">
<img src="${esc(emailAssetUrl(BRANDING.roundLogo))}" alt="" width="44" height="44" style="display:block;margin:0 auto 10px;width:44px;height:44px;border:0;border-radius:50%">
<strong style="color:#ffffff;font-size:14px">${esc(portal)}</strong><br>
${contact ? `Questions? ${contact}<br>` : ""}
<a href="${esc(appUrl("/login"))}" style="color:#c9ccd2;text-decoration:underline">${esc(site.replace(/^https?:\/\//, ""))}</a>
</td></tr></table></td></tr></table></body></html>`;

  const textBlocks = opts.blocks.map((b) => {
    if ("p" in b) return b.p;
    if ("note" in b) return b.note;
    if ("quote" in b) return b.quote.split("\n").map((l) => `> ${l}`).join("\n");
    if ("list" in b) return b.list.map((i) => `- ${i}`).join("\n");
    if ("button" in b) return `${b.button.label}:\n${b.button.url}`;
    return b.details.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");
  });
  const text = [portal.toUpperCase(), opts.heading, ...textBlocks, "--", [portal, support && `Questions? ${support}`, appUrl("/login")].filter(Boolean).join("\n")].join("\n\n");
  return { html, text };
}

async function build(opts: { subject: string; preheader: string; heading: string; blocks: Block[] }): Promise<Template> {
  const s = await getSiteSettings();
  return { subject: opts.subject, replyTo: s.supportEmail, ...render(s, opts) };
}

// --- Access requests ---

export type RequestSummary = {
  brandName: string;
  name: string;
  email: string;
  company: string;
  phone?: string | null;
  fflNumber: string;
  fflExpires?: string | null;
  hasSot: boolean;
  sotNumber?: string | null;
  sotExpires?: string | null;
  message?: string | null;
  files: { kind: string; fileName: string }[];
  autoDebitMethod: "card" | "ach";
  net30Requested: boolean;
  net30SignedName: string | null;
  net30SignerTitle: string | null;
};

function requestDetails(r: RequestSummary): Block {
  return {
    details: [
      ["Brand", r.brandName],
      ["Name", r.name],
      ["Business", r.company],
      ["Email", r.email],
      ["Phone", r.phone],
      ["FFL number", r.fflNumber],
      ["FFL expires", r.fflExpires],
      ["SOT number", r.hasSot ? r.sotNumber || "Not given" : "No SOT"],
      ["SOT expires", r.sotExpires],
      ["Files", r.files.length ? r.files.map((f) => `${f.kind.toUpperCase()}: ${f.fileName}`).join("\n") : "None uploaded"],
      ["Payment method on file", AUTO_DEBIT_METHODS[r.autoDebitMethod]],
      [
        "Payment terms",
        r.net30Requested
          ? `Net ${NET30_DAYS} requested (agreement signed by ${r.net30SignedName}${r.net30SignerTitle ? `, ${r.net30SignerTitle}` : ""}). Auto-debit ${debitDaysAfterShip(NET30_DAYS)} days after each ship date, per shipment, once approved; on the ship date until then.`
          : "Auto-debit on the ship date of each shipment",
      ],
      ["Message", r.message],
    ],
  };
}

/** To the brand's notification emails and the portal admins (adminNotifyEmails). */
export function accessRequestToAdmins(r: RequestSummary) {
  return build({
    subject: `Dealer access request: ${r.company}`,
    preheader: `${r.name} from ${r.company} asked for access through ${r.brandName}.`,
    heading: "New dealer access request",
    blocks: [
      { p: `${r.name} from ${r.company} asked for dealer portal access through ${r.brandName}.` },
      requestDetails(r),
      { button: { label: "Review the request", url: appUrl("/admin/dealers?tab=requests") } },
      { p: "They've been sent a link to set their password and can order right away. Their orders wait in Orders → Approvals; approving their first order (or this request) approves their account, so verify the FFL and SOT first." },
      { note: "Uploaded files can be previewed on the review page and on their held orders." },
    ],
  });
}

/** To staff (adminNotifyEmails): a dealer renewed their FFL or SOT from their Account page. */
export function licenseRenewedToAdmins(p: {
  dealerId: string;
  company: string;
  name: string;
  email: string;
  kind: "FFL" | "SOT";
  from: string | null;
  to: string;
  fileName: string;
  /** The SOT was verified before this change and now waits for a re-check. */
  sotNeedsCheck: boolean;
}) {
  return build({
    subject: `${p.kind} renewed: ${p.company}`,
    preheader: `${p.company} updated their ${p.kind} expiration date to ${p.to}.`,
    heading: `${p.kind} expiration date updated`,
    blocks: [
      { p: `${p.name} from ${p.company} updated their ${p.kind} expiration date and uploaded a copy of the renewed license.` },
      {
        details: [
          ["Dealer", `${p.company} (${p.email})`],
          ["Was", p.from ?? "Not set"],
          ["Now", p.to],
          ["Copy uploaded", p.fileName],
        ],
      },
      { button: { label: "Check it on the Dealers page", url: appUrl(`/admin/dealers#dealer-${p.dealerId}`) } },
      p.kind === "SOT"
        ? { p: p.sotNeedsCheck ? "Their SOT is now marked unverified, so they can't order SOT-only items until you check the copy and tick \"SOT verified\" again." : "Their SOT isn't verified yet. Tick \"SOT verified\" once you've checked the copy." }
        : { p: "The new date applies right away (an expired FFL blocks ordering). If the copy doesn't match, correct the date on the Dealers page or suspend the account." },
    ],
  });
}

/** Optional copy for the dealer, when they tick "Email me a copy" on the form. */
export function accessRequestCopy(r: RequestSummary) {
  return build({
    subject: `Your dealer access request to ${r.brandName}`,
    preheader: "Here's a copy of the request you sent.",
    heading: "We received your request",
    blocks: [
      { p: `Hi ${r.name},` },
      { p: `Thanks for requesting dealer access through ${r.brandName}. Their team will verify your licenses, usually within one or two business days. Here's a copy of what you sent:` },
      requestDetails(r),
      { p: "We've also emailed you a link to set your password. You can order right away; your orders are held until we've verified your licenses." },
      { note: "Didn't send this request? You can ignore this email, or reply to let us know." },
    ],
  });
}

export function accessDenied(p: { name: string; brandName: string }) {
  return build({
    subject: `Your dealer access request to ${p.brandName}`,
    preheader: "An update on your dealer portal request.",
    heading: "About your access request",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Thanks for your interest in becoming a ${p.brandName} dealer. We weren't able to approve your portal access at this time.` },
      { p: "If you think this was a mistake, or your license details have changed, reply to this email and we'll take another look." },
    ],
  });
}

// --- Onboarding ---

/** Sent when a request is approved. Contains the one-time set-password link. */
export async function welcomeApproved(p: { name: string; brandName: string; setPasswordUrl: string }) {
  const s = await getSiteSettings();
  const portal = s.portalName ?? "the dealer portal";
  return build({
    subject: `Welcome to ${portal}: set your password`,
    preheader: `${p.brandName} approved your dealer account.`,
    heading: "You're approved. Welcome aboard!",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Good news: ${p.brandName} approved your dealer account. Set a password to sign in. The link works once and expires in 7 days.` },
      { button: { label: "Set your password", url: p.setPasswordUrl } },
      { p: "Once you're in, you can:" },
      {
        list: [
          "See live dealer pricing and stock across all our brands",
          "Order from several brands in one checkout",
          "Pay by card, ACH or check, or split one order across methods",
          "Track every order and its shipping status",
        ],
      },
      ...(s.welcomeMessage ? [{ p: s.welcomeMessage }] : []),
      { note: "Keep your FFL (and SOT, if you have one) current. Orders are blocked when the license on file has expired." },
    ],
  });
}

/** Sent right after Request access: the account exists (pending) and they can order straight away. */
export async function welcomePending(p: { name: string; setPasswordUrl: string }) {
  const s = await getSiteSettings();
  const portal = s.portalName ?? "the dealer portal";
  return build({
    subject: `Set your password for ${portal}`,
    preheader: "Your dealer account is ready. You can start ordering now.",
    heading: "Your dealer account is ready",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "Thanks for signing up. Set a password to sign in. The link works once and expires in 7 days." },
      { button: { label: "Set your password", url: p.setPasswordUrl } },
      { p: "You can see dealer pricing and place orders right away. While we verify your FFL and SOT, your orders are held: cards are only authorized, not charged, and nothing ships until we approve your account." },
      ...(s.welcomeMessage ? [{ p: s.welcomeMessage }] : []),
      { note: "Didn't sign up? You can ignore this email: nothing happens unless the link is used." },
    ],
  });
}

/** Sent when an admin approves a pending dealer (from Requests, or by approving their order). */
export function dealerApproved(p: { name: string; url: string }) {
  return build({
    subject: "Your dealer account is approved",
    preheader: "We verified your licenses. Your orders can now ship.",
    heading: "You're approved",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "We've verified your FFL and SOT and approved your dealer account. Approved orders now ship as soon as they're paid." },
      { button: { label: "Go to the dealer portal", url: p.url } },
      { note: "Keep your FFL and SOT current. Orders are blocked when the license on file has expired." },
    ],
  });
}

/** Sent when an admin approves a dealer's Net 30 request (Admin → Dealers). */
export function net30Approved(p: { name: string; creditLimit: string | null; url: string }) {
  return build({
    subject: `Your Net ${NET30_DAYS} terms are approved`,
    preheader: `You can now choose Net ${NET30_DAYS} at checkout.`,
    heading: `You're on Net ${NET30_DAYS}`,
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `We've approved your request for Net ${NET30_DAYS} payment terms. Choose Net ${NET30_DAYS} as your payment option at checkout.` },
      {
        details: [
          ["Terms", `Net ${NET30_DAYS}`],
          ["Auto-debit", `${debitDaysAfterShip(NET30_DAYS)} days after each shipment's ship date, for that shipment's items only`],
          ["Credit limit", p.creditLimit],
        ],
      },
      { button: { label: "Go to the dealer portal", url: p.url } },
      { note: "Keep your payment method on file current. Past-due invoices pause ordering on terms until they're paid." },
    ],
  });
}

/** Sent when an admin declines a dealer's Net 30 request (Admin → Dealers). */
export function net30Declined(p: { name: string; url: string }) {
  return build({
    subject: `About your Net ${NET30_DAYS} request`,
    preheader: `Your Net ${NET30_DAYS} request wasn't approved at this time.`,
    heading: `Net ${NET30_DAYS} request`,
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `We weren't able to approve your request for Net ${NET30_DAYS} payment terms at this time. You can keep ordering as usual: your payment method on file is auto-debited on the ship date of each shipment.` },
      { button: { label: "Go to the dealer portal", url: p.url } },
      { note: "Questions, or want us to take another look later? Just reply or contact us." },
    ],
  });
}

/** Sent after a dealer sets their password for the first time. */
export async function accountReady(p: { name: string }) {
  return build({
    subject: "Your dealer account is ready",
    preheader: "You're all set. Here's how to get started.",
    heading: "You're all set",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "Your password is saved and your dealer account is ready to use. A few places to start:" },
      { details: [["Inventory", appUrl("/inventory")], ["Your orders", appUrl("/orders")], ["Sign in", appUrl("/login")]] },
      { button: { label: "Browse inventory", url: appUrl("/inventory") } },
      { note: "Forgot your password later? Use the \"Forgot password\" link on the sign-in page." },
    ],
  });
}

/** Sent to new brand/super admins created on the Dealers page. */
export function adminInvite(p: { name: string; setPasswordUrl: string }) {
  return build({
    subject: "You've been added as a dealer portal admin",
    preheader: "Set your password to get started.",
    heading: "You're an admin on the dealer portal",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "You've been added as an admin. Set a password to sign in. The link expires in 7 days." },
      { button: { label: "Set your password", url: p.setPasswordUrl } },
    ],
  });
}

/** "Send password link" on the Dealers page. */
export function setupLinkResent(p: { name: string; setPasswordUrl: string }) {
  return build({
    subject: "Your new dealer portal password link",
    preheader: "Here's a new link to set your password.",
    heading: "Set your password",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "Here's a new link to set your dealer portal password. It works once and expires in 7 days. Any older links no longer work." },
      { button: { label: "Set your password", url: p.setPasswordUrl } },
    ],
  });
}

// --- Passwords ---

export function passwordReset(p: { name: string; resetUrl: string; minutes: number }) {
  return build({
    subject: "Reset your dealer portal password",
    preheader: `This link expires in ${p.minutes} minutes.`,
    heading: "Reset your password",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `We got a request to reset your password. The link works once and expires in ${p.minutes} minutes.` },
      { button: { label: "Choose a new password", url: p.resetUrl } },
      { note: "Didn't ask for this? You can ignore this email. Your password won't change unless you open the link and choose a new one." },
    ],
  });
}

export function passwordChanged(p: { name: string }) {
  return build({
    subject: "Your dealer portal password was changed",
    preheader: "If this was you, there's nothing else to do.",
    heading: "Your password was changed",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Your dealer portal password was just changed (${new Date().toUTCString()}). If this was you, there's nothing else to do.` },
      { p: "If you didn't change it, reset your password right away and reply to this email so we can secure your account." },
      { button: { label: "Reset password", url: appUrl("/forgot-password") } },
    ],
  });
}

// --- Account email ---

/** Sent to both the old and the new address when a sign-in email changes (by an admin, or confirmed by the dealer). */
export function emailChanged(p: { name: string; from: string; to: string; toOldAddress: boolean; bySelf?: boolean }) {
  return build({
    subject: "Your dealer portal email was changed",
    preheader: `You now sign in with ${p.to}.`,
    heading: "Your sign-in email was changed",
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p: p.bySelf
          ? `The email on your dealer portal account was changed from your Account page and confirmed from the new address (${new Date().toUTCString()}).`
          : `Our team changed the email on your dealer portal account (${new Date().toUTCString()}).`,
      },
      { details: [["Old email", p.from], ["New email", p.to]] },
      {
        p: p.toOldAddress
          ? `From now on, sign in and get portal emails at ${p.to}. This address won't get them any more.`
          : "From now on, sign in with this address. Your password and two-step verification haven't changed.",
      },
      { p: "Didn't ask for this? Reply to this email straight away so we can secure your account." },
    ],
  });
}

/** To the new address: click to finish changing the sign-in email (Account → Profile). */
export function confirmEmailChange(p: { name: string; from: string; to: string; url: string; hours: number }) {
  return build({
    subject: "Confirm your new dealer portal email",
    preheader: `Click to start signing in with ${p.to}.`,
    heading: "Confirm your new email",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `You asked to change the email on your dealer portal account to this address. Click below to confirm. Until you do, keep signing in with ${p.from}.` },
      { button: { label: "Confirm new email", url: p.url } },
      { note: `This link works for ${p.hours} hours. Didn't ask for this? Ignore this email and nothing changes.` },
    ],
  });
}

/** To the current address, as soon as a change is asked for, so a stolen session can't move the account quietly. */
export function emailChangeRequested(p: { name: string; to: string; hours: number }) {
  return build({
    subject: "Someone asked to change your dealer portal email",
    preheader: `A change to ${p.to} is waiting for confirmation.`,
    heading: "Email change requested",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Someone signed in to your dealer portal account asked to move it to a new email. It only changes if the new address confirms within ${p.hours} hours.` },
      { details: [["New email", p.to], ["Requested", new Date().toUTCString()]] },
      { p: `Was this you? You don't need to do anything. If not, sign in, cancel it under Your account → Profile, and change your password: ${appUrl("/account?tab=security")}` },
    ],
  });
}

// --- Two-step verification ---

export function twoFactorEnabled(p: { name: string; method?: "app" | "email" }) {
  const email = p.method === "email";
  const source = email ? "a code we email to this address" : "a code from your authenticator app";
  return build({
    subject: "Two-step verification is on",
    preheader: `Your account now asks for ${source}.`,
    heading: "Two-step verification is on",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Two-step verification was turned on for your dealer portal account (${new Date().toUTCString()}). From now on, signing in asks for ${source} as well as your password.` },
      email
        ? { note: "For stronger protection, you can switch to an authenticator app at any time on your account page." }
        : { note: "Keep your recovery codes somewhere safe. If you lose your phone, a recovery code is how you get back in." },
      { p: "Didn't do this? Reset your password right away and reply to this email." },
    ],
  });
}

export function twoFactorDisabled(p: { name: string; byAdmin: boolean }) {
  return build({
    subject: "Two-step verification was turned off",
    preheader: "Your account no longer asks for an authenticator code.",
    heading: "Two-step verification is off",
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p: p.byAdmin
          ? "At your request, our team turned off two-step verification on your dealer portal account. You'll sign in with just your password until you turn it back on."
          : `Two-step verification was turned off for your dealer portal account (${new Date().toUTCString()}).`,
      },
      { button: { label: "Turn it back on", url: appUrl("/account?tab=security#two-factor") } },
      { p: "Didn't expect this? Reset your password right away and reply to this email." },
    ],
  });
}

export function signInCode(p: { name: string; code: string; minutes: number; setup: boolean }) {
  return build({
    subject: `${p.code} is your dealer portal ${p.setup ? "verification" : "sign-in"} code`,
    preheader: `It expires in ${p.minutes} minutes.`,
    heading: p.setup ? "Confirm your email" : "Your sign-in code",
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p: p.setup
          ? "Enter this code in the dealer portal to turn on two-step verification by email:"
          : "Enter this code in the dealer portal to finish signing in:",
      },
      { details: [["Code", p.code]] },
      { note: `It works once and expires in ${p.minutes} minutes. We'll never ask you for this code by phone or email.` },
      {
        p: p.setup
          ? "Didn't ask for this? You can ignore this email."
          : "Didn't try to sign in? Someone may know your password. Reset it right away and reply to this email.",
      },
    ],
  });
}

export function newSignIn(p: { name: string; device: string; where: string; when: string }) {
  return build({
    subject: "New sign-in to your dealer portal account",
    preheader: `${p.device}, ${p.where}`,
    heading: "New sign-in",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: "Your dealer portal account was just signed in to from a device or network we haven't seen in the last 90 days:" },
      { details: [["Device", p.device], ["Location", p.where], ["When", p.when]] },
      { p: "If this was you, there's nothing to do." },
      { button: { label: "Review sign-in activity", url: appUrl("/account?tab=security#activity") } },
      { p: "Wasn't you? Change your password right away, sign out all other devices from the same page, and reply to this email." },
      { note: "You can turn these emails off under Your account → Login & security → Login alerts." },
    ],
  });
}

export function accountLocked(p: { name: string; minutes: number; where: string }) {
  return build({
    subject: "Your dealer portal account was locked after failed sign-ins",
    preheader: `Too many wrong passwords. It unlocks in ${p.minutes} minutes.`,
    heading: "Account temporarily locked",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Someone entered the wrong password for your account too many times (last attempt from ${p.where}), so we've locked sign-ins for ${p.minutes} minutes.` },
      { p: "If it was you, wait and try again, or use \"Forgot password\" on the sign-in page." },
      { p: "If it wasn't, someone may be guessing your password. Once you're back in, change it and turn on two-step verification if it isn't on." },
      { button: { label: "Review sign-in activity", url: appUrl("/account?tab=security#activity") } },
      { note: "You can turn these emails off under Your account → Login & security → Login alerts." },
    ],
  });
}

export function recoveryCodeUsed(p: { name: string; left: number }) {
  return build({
    subject: "A recovery code was used to sign in",
    preheader: `You have ${p.left} recovery code${p.left === 1 ? "" : "s"} left.`,
    heading: "A recovery code was used",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Someone signed in to your dealer portal account with one of your recovery codes (${new Date().toUTCString()}). You have ${p.left} left.` },
      ...(p.left <= 3 ? [{ p: "You're running low. Create a new set on your account page." } as Block] : []),
      { button: { label: "Manage two-step verification", url: appUrl("/account?tab=security#two-factor") } },
      { p: "Wasn't you? Reset your password right away and reply to this email." },
    ],
  });
}

// --- Stock alerts ---

/** "Notify me" items that are back in stock (src/lib/stock-alerts.ts). One email per dealer per run. */
export function backInStock(p: { name: string; items: { name: string; brandName: string; url: string }[] }) {
  const one = p.items.length === 1;
  return build({
    subject: one ? `Back in stock: ${p.items[0]!.name}` : `${p.items.length} items you asked about are back in stock`,
    preheader: one ? "The item you asked us to watch is available again." : "Items you asked us to watch are available again.",
    heading: one ? "It's back in stock" : "They're back in stock",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: one ? "You asked us to let you know when this item was available again. It is:" : "You asked us to let you know when these items were available again. They are:" },
      { details: p.items.map((i) => [`${i.name} (${i.brandName})`, i.url] as [string, string]) },
      { button: { label: one ? "View the item" : "Browse inventory", url: one ? p.items[0]!.url : appUrl("/inventory") } },
      { note: "Stock can go quickly and isn't held for you. Each alert is sent once; turn it on again from the product page if you need another." },
    ],
  });
}

// --- Orders and payments (to the dealer and their billing email) ---

/** Checkout: the order is waiting for approval. `note` says what happened to each payment. */
export function orderReceived(p: { name: string; number: number; total: string; note: string; url: string }) {
  return build({
    subject: `Order #${p.number} received`,
    preheader: `We received order #${p.number} for $${p.total}.`,
    heading: "We received your order",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `Thanks, we received order #${p.number} for $${p.total}.${p.note}` },
      { button: { label: "View your order", url: p.url } },
    ],
  });
}

export function orderApproved(p: { name: string; number: number; charged?: string; processing: boolean; invoiced: boolean; url: string }) {
  return build({
    subject: `Order #${p.number} approved`,
    preheader: p.processing ? "It's on its way to the warehouse." : "Items ship once your payment clears.",
    heading: `Order #${p.number} is approved`,
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p:
          `Good news: order #${p.number} has been approved.` +
          (p.charged ? ` Your card has been charged ${p.charged}.` : "") +
          (p.processing ? " It's on its way to the warehouse." : " Items ship once your payment clears.") +
          (p.invoiced ? ` Invoice amounts can be paid on the Billing page: ${appUrl("/billing")}` : ""),
      },
      { button: { label: "View your order", url: p.url } },
    ],
  });
}

export function orderRejected(p: { name: string; number: number; reason?: string; url: string }) {
  return build({
    subject: `Order #${p.number} was not approved`,
    preheader: "You have not been charged.",
    heading: `Order #${p.number} was not approved`,
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `We weren't able to approve order #${p.number}.` },
      ...(p.reason ? [{ details: [["Reason", p.reason]] } as Block] : []),
      { p: "You have not been charged: any card authorization or bank payment for this order has been voided. A card hold can take a few business days to drop off your statement." },
      { button: { label: "View the order", url: p.url } },
      { note: "Questions? Reply to this email." },
    ],
  });
}

/** A brand marked its part of an order Completed in WooCommerce (src/lib/cancel-order.ts). */
export function orderShipped(p: { name: string; number: number; brandName: string; tracking: string | null; multiBrand: boolean; url: string }) {
  return build({
    subject: p.multiBrand ? `Order #${p.number}: your ${p.brandName} items shipped` : `Order #${p.number} has shipped`,
    preheader: p.tracking ? `Tracking: ${p.tracking}` : "It's on its way.",
    heading: p.multiBrand ? `Your ${p.brandName} items are on the way` : `Order #${p.number} is on the way`,
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p: p.multiBrand
          ? `The ${p.brandName} part of order #${p.number} has shipped. Items from the order's other brands ship separately, with an email for each.`
          : `Order #${p.number} has shipped.`,
      },
      { details: [["Order", `#${p.number}`], ["Shipped by", p.brandName], ["Tracking", p.tracking]] },
      { button: { label: "View your order", url: p.url } },
      { note: "Don't want shipping emails? Turn them off under Your account → Notifications." },
    ],
  });
}

/** What an admin wrote to someone who used the contact form, with that person's message under it. */
export function contactReply(p: { subject: string; message: string; original: string }) {
  return build({
    subject: p.subject,
    preheader: p.message.split("\n")[0].slice(0, 120),
    heading: "Support has replied to your message",
    blocks: [{ p: "View the reply below." }, { note: "Our reply:" }, ...paragraphs(p.message), { note: "To answer, just reply to this email." }, { note: "Your message:" }, { quote: p.original }],
  });
}

/** Text as typed, split into paragraphs at its blank lines. */
const paragraphs = (text: string): Block[] =>
  text
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => ({ p: para }));

export function dealerBroadcast(p: { kind: BroadcastKind; subject: string; message: string; link?: { label: string; url: string } | null }) {
  const why = BROADCAST_KINDS[p.kind].why;
  return build({
    subject: p.subject,
    preheader: p.message.split("\n")[0].slice(0, 120),
    heading: p.subject,
    blocks: [
      ...paragraphs(p.message),
      ...(p.link ? [{ button: p.link }] : []),
      {
        note:
          `You're getting this because ${why}.` +
          (p.kind === "policy" ? "" : ` Choose which emails you get: ${appUrl("/account?tab=notifications")}`),
      },
    ],
  });
}

/** An auto-debit didn't go through (declined, no payment method on file…). */
export function autoDebitFailed(p: { name: string; number: number; amount: string; reason: string; retries: boolean }) {
  return build({
    subject: `Action needed: we couldn't auto-debit invoice #${p.number}`,
    preheader: `The $${p.amount} auto-debit for order #${p.number} didn't go through.`,
    heading: "Auto-debit didn't go through",
    blocks: [
      { p: `Hi ${p.name},` },
      { p: `We tried to charge $${p.amount} for order #${p.number} to your payment method on file, but it didn't go through.` },
      { details: [["Order", `#${p.number}`], ["Amount", `$${p.amount}`], ["Reason", p.reason]] },
      { p: p.retries ? "We'll try again tomorrow. To avoid that, pay the invoice now or update your payment method on the Billing page." : "Please pay the invoice on the Billing page, or update your payment method there." },
      { button: { label: "Go to billing", url: appUrl("/billing") } },
      { note: "Past-due invoices pause ordering on terms until they're paid." },
    ],
  });
}

/**
 * Paying invoices on the Billing page, or an auto-debit (`auto`, src/lib/auto-debit.ts).
 * `lines`: one row per order and brand paid.
 */
export function paymentReceipt(p: { name: string; total: string; how: string; ach: boolean; multiBrand: boolean; lines: [string, string][]; fee?: string; auto?: boolean }) {
  return build({
    subject: p.auto ? `Auto-debit: $${p.total} charged to your payment method on file` : `Payment received: $${p.total}`,
    preheader: p.auto ? `We charged $${p.total} for your invoice, as set out in your payment terms.` : `We received your payment of $${p.total}.`,
    heading: p.auto ? "Invoice auto-debited" : "Payment received",
    blocks: [
      { p: `Hi ${p.name},` },
      {
        p:
          (p.auto
            ? `As set out in your payment terms, we charged $${p.total} to your payment method on file (${p.how}) for the invoice below.`
            : `Thanks, we received your payment of $${p.total} (${p.how}).`) +
          (p.ach ? " Bank payments take a few business days to clear." : "") +
          (p.multiBrand ? " It shows as a separate charge from each brand." : ""),
      },
      { details: [...p.lines, ...(p.fee ? [["Card processing fee", `$${p.fee}`] as [string, string]] : [])] },
      { button: { label: "View billing", url: appUrl("/billing") } },
    ],
  });
}
