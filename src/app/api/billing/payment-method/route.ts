import { NextResponse, type NextRequest } from "next/server";
import { getApiUser } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rate-limit";
import { removePaymentMethod, savePaymentMethod, savePaymentMethodSchema, setDefaultMethod } from "@/lib/saved-payments";

/** A saved method's id: a uuid, or "legacy" for one saved before there could be several. */
const methodId = (v: unknown) => (typeof v === "string" && /^(legacy|[0-9a-f-]{36})$/i.test(v) ? v : null);

export const maxDuration = 60;

/** Save another card or bank account (Billing page, Account → Payments). */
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

/** Remove one saved method (?id=). Auto-debit moves to the next one, or stops if none are left. */
export async function DELETE(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const id = methodId(req.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ ok: false, error: "Which payment method? Reload the page and try again." }, { status: 400 });
  const r = await removePaymentMethod(user.id, id);
  return NextResponse.json(r, { status: r.found ? 200 : 404 });
}

/** Make a saved method the default: { id }. */
export async function PATCH(req: NextRequest) {
  const user = await getApiUser();
  if (!user) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = methodId(body?.id);
  if (!id || !(await setDefaultMethod(user.id, id))) return NextResponse.json({ ok: false, error: "That payment method is no longer saved. Reload the page." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
