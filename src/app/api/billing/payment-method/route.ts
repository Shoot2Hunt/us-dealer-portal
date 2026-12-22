import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { removePaymentMethods, savePaymentMethod, savePaymentMethodSchema } from "@/lib/saved-payments";

export const maxDuration = 60;

/** Save (or replace) the card or bank account kept on file for auto-debit (Billing page). */
export async function POST(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  // Saving a card runs a $0 check with the issuer: limit it like payments, against card testing.
  const limit = await rateLimit(`save-method:${user.id}`, 5, 60);
  if (!limit.ok) {
    return NextResponse.json({ ok: false, error: `Too many tries. Please wait ${limit.retryMinutes} minute${limit.retryMinutes === 1 ? "" : "s"} and try again.` }, { status: 429 });
  }
  const parsed = savePaymentMethodSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    const error = field === "agree" ? "Tick the box to authorize auto-debit." : field === "tokens" ? "Payment details are missing." : "Check your payment details.";
    return NextResponse.json({ ok: false, error }, { status: 400 });
  }
  try {
    const r = await savePaymentMethod(user, parsed.data);
    return NextResponse.json(r, { status: r.ok ? 200 : 422 });
  } catch (err) {
    console.error("[billing/payment-method]", err);
    return NextResponse.json({ ok: false, error: "Something went wrong saving your payment method. Try again in a moment." }, { status: 500 });
  }
}

/** Remove the saved payment method. Auto-debit stops until another is saved. */
export async function DELETE() {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const r = await removePaymentMethods(user.id);
  return NextResponse.json(r);
}
