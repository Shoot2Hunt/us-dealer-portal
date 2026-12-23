"use server";

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, users } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { reportError } from "@/lib/errors";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { subscribeToMailchimp } from "@/lib/mailchimp";

export type SubscribeState = { ok: boolean; message: string } | undefined;

const emailSchema = z.string().trim().toLowerCase().email().max(254);

/**
 * The footer's "Never miss a drop" box: adds the email to the Mailchimp audience
 * (src/lib/mailchimp.ts). Open to anyone, so it's rate-limited per visitor. When a signed-in
 * dealer subscribes their own email, their account's Marketing & promotions emails
 * (Account → Notifications) are turned on too.
 */
export async function subscribeNewsletter(_: SubscribeState, form: FormData): Promise<SubscribeState> {
  const parsed = emailSchema.safeParse(form.get("email"));
  if (!parsed.success) return { ok: false, message: "Enter a valid email address." };
  const email = parsed.data;

  const limit = await rateLimit(`newsletter:${await clientKey()}`, 5, 60);
  if (!limit.ok) return { ok: false, message: `Too many attempts. Try again in ${limit.retryMinutes} minute${limit.retryMinutes === 1 ? "" : "s"}.` };

  let result;
  try {
    result = await subscribeToMailchimp(email);
  } catch (err) {
    return { ok: false, message: `Couldn't subscribe you right now. Please try again (reference ${reportError("newsletter subscribe", err)}).` };
  }
  if (!result.ok) return { ok: false, message: result.message };

  const user = await getCurrentUser();
  if (user && user.email.toLowerCase() === email && !user.notifyPromotions) {
    try {
      await db().update(users).set({ notifyPromotions: true }).where(eq(users.id, user.id));
      refresh();
    } catch (err) {
      reportError("newsletter account pref", err);
    }
  }
  return { ok: true, message: result.already ? "You're already on the list. Thanks!" : (result.message ?? "Thanks for subscribing!") };
}
