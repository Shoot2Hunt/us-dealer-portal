import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { getApiUser, isAdmin } from "@/lib/auth/session";
import { isPendingDealer } from "@/lib/auth/roles";
import { LICENSE_DOC_LABEL, readLicenseFile, saveDealerLicenseFile } from "@/lib/license-docs";
import { rateLimit, tooManyMessage } from "@/lib/rate-limit";
import { adminNotifyEmails, sendEmail } from "@/lib/email";
import { licenseRenewedToAdmins } from "@/lib/email-templates";
import { audit } from "@/lib/audit";

/** A slow connection can take a while to send a 4MB scan. */
export const maxDuration = 60;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** FFLs run 3 years; anything further out than this is a typo. */
const MAX_YEARS_AHEAD = 4;

/**
 * A dealer renews their FFL or SOT from their Account page: the new expiration date plus a copy
 * of the renewed license, one file per request (like /api/license-upload) so it can be up to 4MB.
 * The date applies at once; a verified SOT goes back to unverified until an admin checks the
 * copy; staff are emailed either way.
 */
export async function POST(req: NextRequest) {
  // Same-site only (the session cookie is SameSite=Lax too).
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return fail("Not allowed.", 403);
  const user = await getApiUser();
  if (!user || isAdmin(user) || user.role !== "dealer") return fail("Sign in with your dealer account.", 401);
  const limit = await rateLimit(`license-renewal:${user.id}`, 10, 60);
  if (!limit.ok) return fail(tooManyMessage(limit.retryMinutes), 429);

  const form = await req.formData().catch(() => null);
  const kind = form?.get("kind");
  if (!form || (kind !== "ffl" && kind !== "sot")) return fail("Choose FFL or SOT.", 400);
  const label = LICENSE_DOC_LABEL[kind];

  const expires = String(form.get("expires") ?? "").trim();
  const today = new Date().toISOString().slice(0, 10);
  const latest = new Date(Date.now() + MAX_YEARS_AHEAD * 365 * 86_400_000).toISOString().slice(0, 10);
  if (!DATE.test(expires) || Number.isNaN(Date.parse(expires))) return fail(`Enter your renewed ${label}'s expiration date.`, 422);
  if (expires <= today) return fail(`That date has passed. Enter the expiration date on your renewed ${label}.`, 422);
  if (expires > latest) return fail(`That date is more than ${MAX_YEARS_AHEAD} years away. Check the expiration date on your ${label}.`, 422);

  const file = await readLicenseFile(form.get("file"), kind);
  if (!file) return fail(`Upload a copy of your renewed ${label} (PDF, JPG, PNG or WebP, up to 4MB).`, 422);
  if (typeof file === "string") return fail(file, 422);

  try {
    const from = kind === "ffl" ? user.fflExpires : user.sotExpires;
    await saveDealerLicenseFile(user.id, file);
    // A verified SOT must be checked again against the new copy. A pending dealer's SOT is
    // already waiting on approval (hasCurrentSot reads their date until then).
    const sotNeedsCheck = kind === "sot" && user.sotVerified && !isPendingDealer(user);
    await db()
      .update(users)
      .set(kind === "ffl" ? { fflExpires: expires } : { sotExpires: expires, ...(sotNeedsCheck ? { sotVerified: false } : {}) })
      .where(eq(users.id, user.id));
    await audit(user, "dealer.license_renewed", `user:${user.id}`, { kind, from, to: expires, fileName: file.fileName, sotUnverified: sotNeedsCheck });

    // The change is saved: an email problem is logged (/admin/emails), not shown as a failure.
    const to = await adminNotifyEmails();
    if (to.length) {
      await sendEmail({
        to,
        kind: "license.renewed",
        replyTo: user.email,
        ...(await licenseRenewedToAdmins({
          dealerId: user.id, company: user.company ?? user.name, name: user.name, email: user.email,
          kind: label === "FFL" ? "FFL" : "SOT", from, to: expires, fileName: file.fileName, sotNeedsCheck,
        })),
      });
    }
    const message =
      kind === "sot" && !isPendingDealer(user)
        ? `Saved. We'll check your renewed SOT; until then SOT-only items can't be ordered.`
        : `Saved. Your ${label} now expires ${expires}. We've let our team know.`;
    return NextResponse.json({ ok: true, message });
  } catch (err) {
    console.error("[license-renewal]", err);
    return fail("Couldn't save your renewal. Please try again.", 500);
  }
}

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });
