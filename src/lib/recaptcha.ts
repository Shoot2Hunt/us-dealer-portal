import "server-only";
import { headers } from "next/headers";
import { getRecaptchaSecretSetting, getSecuritySettings } from "@/lib/portal-data";
import { reportError } from "@/lib/errors";

/**
 * Google reCAPTCHA v3 on the public forms (Studio → Security → Bot protection). Invisible:
 * Google scores each visitor 0.0 (bot) – 1.0 (person) and we refuse low scores.
 *
 * Both keys are entered in Studio → Security. The secret key is write-only there (never sent
 * back to the browser); the RECAPTCHA_SECRET_KEY env var, if set, wins over it. Protection is
 * only switched on when both keys exist, so a half-finished setup never locks anyone out.
 */

export type CaptchaForm = "login" | "requestAccess" | "forgotPassword" | "contact";

async function secretKey(): Promise<string | undefined> {
  return process.env.RECAPTCHA_SECRET_KEY?.trim() || (await getRecaptchaSecretSetting());
}

/** The site key to render on this form, or null when the form isn't protected. */
export async function captchaSiteKey(form: CaptchaForm): Promise<string | null> {
  // Off under `next dev`: Google refuses tokens from domains not listed on the key (usually
  // localhost), which blocks signing in locally. Set RECAPTCHA_IN_DEV=1 to test it locally.
  if (process.env.NODE_ENV === "development" && process.env.RECAPTCHA_IN_DEV !== "1") return null;
  const { recaptcha } = await getSecuritySettings();
  if (!recaptcha.enabled || !recaptcha.siteKey || !(await secretKey())) return null;
  return recaptcha.forms.includes(form) ? recaptcha.siteKey : null;
}

const BLOCKED = "We couldn't confirm you're not a bot. Please reload the page and try again. If it keeps happening, contact us.";

/**
 * Check the token the form sent (hidden "captchaToken" field). Returns an error message to
 * show, or null when it passed (or the form isn't protected). If Google itself can't be
 * reached we let the request through and log it, rather than lock real dealers out.
 */
export async function checkCaptcha(form: CaptchaForm, data: FormData): Promise<string | null> {
  if (!(await captchaSiteKey(form))) return null;
  const token = String(data.get("captchaToken") ?? "");
  if (!token || token.length > 4000) {
    console.warn(`[recaptcha] ${form} refused: no token (Google's script blocked or didn't load)`);
    return BLOCKED;
  }

  const [{ recaptcha }, secret] = await Promise.all([getSecuritySettings(), secretKey()]);
  if (!secret) return null;
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "";
  let result: { success?: boolean; score?: number; action?: string; "error-codes"?: string[] };
  try {
    const res = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    result = await res.json();
  } catch (err) {
    reportError("recaptcha verify (allowed through)", err, { form });
    return null;
  }

  // A bad secret key is our setup problem, not the visitor's: log it loudly and let them through.
  if (result["error-codes"]?.includes("invalid-input-secret")) {
    reportError("recaptcha", new Error("The reCAPTCHA secret key is wrong (allowed through)"), { form });
    return null;
  }
  if (!result.success || result.action !== form || (result.score ?? 0) < recaptcha.minScore) {
    // Why, for the server logs: e.g. timeout-or-duplicate (reused/expired token), a low score,
    // or browser-error / a domain not on the key's list in Google's reCAPTCHA admin console.
    console.warn(`[recaptcha] ${form} refused: success=${result.success} action=${result.action} score=${result.score} min=${recaptcha.minScore} errors=${(result["error-codes"] ?? []).join(",") || "none"} hostname=${(result as { hostname?: string }).hostname ?? "?"}`);
    return BLOCKED;
  }
  return null;
}
