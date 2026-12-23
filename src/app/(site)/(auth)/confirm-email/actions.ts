"use server";

import { applyEmailChange, emailTaken, findPendingEmailChange } from "@/lib/email-change";
import { logAccess } from "@/lib/access-log";
import { reportError } from "@/lib/errors";
import { clientKey, rateLimit, tooManyMessage } from "@/lib/rate-limit";

export type ConfirmState = { ok: true; email: string } | { ok: false; error: string } | undefined;

/** The button on /confirm-email: switches the account to the address the link was sent to. */
export async function confirmEmail(_: ConfirmState, form: FormData): Promise<ConfirmState> {
  const token = String(form.get("token") ?? "");
  try {
    const limit = await rateLimit(`confirm-email:${await clientKey()}`, 20, 15);
    if (!limit.ok) return { ok: false, error: tooManyMessage(limit.retryMinutes) };
    const user = await findPendingEmailChange(token);
    if (!user?.pendingEmail) return { ok: false, error: "This link has expired or was already used. Ask for a new one from Your account → Profile." };
    const email = user.pendingEmail;
    if (await emailTaken(email, user.id)) return { ok: false, error: "That email now belongs to another account, so it can't be used. Contact us if that's unexpected." };
    const changed = await applyEmailChange(user, email, { bySelf: true });
    if (!changed) return { ok: false, error: "That email now belongs to another account, so it can't be used." };
    await logAccess("email_changed", { userId: user.id, email });
    return { ok: true, email };
  } catch (err) {
    return { ok: false, error: `Something went wrong on our side. Please try again, or contact us and mention reference ${reportError("confirm email change", err)}.` };
  }
}
