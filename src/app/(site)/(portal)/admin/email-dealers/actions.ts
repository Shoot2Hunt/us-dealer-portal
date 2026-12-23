"use server";

import { after } from "next/server";
import { z } from "zod";
import { requireCapability } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/errors";
import { BROADCAST_KINDS, type BroadcastKind } from "@/lib/broadcast-kinds";
import { broadcastLinkUrl, broadcastRecipients, sendBroadcast, type Broadcast } from "@/lib/broadcast";

export type BroadcastState = { ok: boolean; message: string } | undefined;

const schema = z.object({
  kind: z.enum(Object.keys(BROADCAST_KINDS) as [BroadcastKind, ...BroadcastKind[]]),
  subject: z.string().trim().min(3, "Add a subject.").max(150, "Keep the subject under 150 characters."),
  message: z.string().trim().min(10, "Write a message.").max(10_000, "Keep the message under 10,000 characters."),
  linkLabel: z.string().trim().max(60).optional(),
  linkUrl: z.string().trim().max(500).optional(),
  test: z.string().optional(),
});

/** Admin → Email dealers. "Send me a test" sends one copy to the admin; "Send" emails everyone in the audience. */
export async function emailDealers(_: BroadcastState, form: FormData): Promise<BroadcastState> {
  const admin = await requireCapability("dealers.email");
  const parsed = schema.safeParse(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form." };
  const { kind, subject, message, linkLabel, linkUrl, test } = parsed.data;

  let link: Broadcast["link"] = null;
  if (linkUrl) {
    const url = broadcastLinkUrl(linkUrl);
    if (!url) return { ok: false, message: "The link must start with https:// or be a portal path like /inventory." };
    link = { label: linkLabel || "Learn more", url };
  }
  const b: Broadcast = { kind, subject, message, link };

  if (test) {
    const r = await sendBroadcast(b, [admin.email]);
    return r.failed ? { ok: false, message: "The test email couldn't be sent. See Settings → Email log." } : { ok: true, message: `Test sent to ${admin.email}.` };
  }

  const to = await broadcastRecipients(kind);
  if (!to.length) return { ok: false, message: "No dealers get this kind of email right now, so nothing was sent." };
  await audit(admin, "dealers.email", `broadcast:${kind}`, { subject, recipients: to.length });
  // Sent after the response, so a big list doesn't keep the page waiting.
  after(async () => {
    try {
      const r = await sendBroadcast(b, to);
      if (r.failed) reportError("dealer broadcast", `${r.failed} of ${to.length} emails failed`, { kind, subject });
    } catch (err) {
      reportError("dealer broadcast", err, { kind, subject });
    }
  });
  return { ok: true, message: `Sending to ${to.length} dealer${to.length === 1 ? "" : "s"}. Each send shows in Settings → Email log.` };
}
