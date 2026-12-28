import { NextResponse, type NextRequest } from "next/server";
import { messageIdFrom, parseInbound, saveInbound, verifyMailgunSignature } from "@/lib/contact-inbox";
import { reportError } from "@/lib/errors";

export const maxDuration = 60;

/**
 * Emails sent to a reply address (src/lib/contact-inbox.ts), posted here by a Mailgun route.
 * Mailgun stops on 200 and 406, and tries again for 8 hours on anything else.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "bad body" }, { status: 400 });
  const field = (k: string) => String(form.get(k) ?? "");
  if (!verifyMailgunSignature({ timestamp: field("timestamp"), token: field("token"), signature: field("signature") })) {
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }
  const messageId = messageIdFrom(field("recipient"));
  if (!messageId) return NextResponse.json({ error: "unknown address" }, { status: 406 });
  try {
    await saveInbound(messageId, parseInbound(form));
    return NextResponse.json({ ok: true });
  } catch (err) {
    reportError("mailgun inbound", err, { messageId });
    return NextResponse.json({ error: "not saved" }, { status: 500 });
  }
}
