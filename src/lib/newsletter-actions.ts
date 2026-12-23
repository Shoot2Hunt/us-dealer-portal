"use server";

import { refresh } from "next/cache";
import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/session";
import { reportError } from "@/lib/errors";

export type SubscribeState = { ok: boolean; message: string } | undefined;

/**
 * The footer's "Never miss a drop" box. There's no separate mailing list: subscribing turns on
 * the account's Marketing & promotions emails (Account → Notifications), which staff send from
 * Admin → Email dealers.
 */
export async function subscribeNewsletter(_: SubscribeState, form: FormData): Promise<SubscribeState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "Sign in to your dealer account to subscribe." };
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (email && email !== user.email.toLowerCase()) {
    return { ok: false, message: `Use your account email (${user.email}), or change it under Your account → Profile.` };
  }
  try {
    if (!user.notifyPromotions) await db().update(users).set({ notifyPromotions: true }).where(eq(users.id, user.id));
    refresh();
    return { ok: true, message: "You're subscribed. Manage it under Your account → Notifications." };
  } catch (err) {
    return { ok: false, message: `Couldn't subscribe you. Please try again (reference ${reportError("newsletter subscribe", err)}).` };
  }
}
