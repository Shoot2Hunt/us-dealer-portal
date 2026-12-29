import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { BRANDING } from "@/lib/branding";
import { checkReply, replySubject } from "@/lib/contact-reply-shared";

/** Answering a contact message, against stand-ins for the database and the email provider. */

type Replies = typeof import("@/lib/contact-replies");
let replies: Replies;
let record: Record<string, unknown> | null;
let mails: Record<string, unknown>[] = [];
let updates: unknown[] = [];
let sendOk = true, provider = true, limited = false, updateFails = false;

before(async () => {
  const stub = (path: string, exports: object) => (require.cache[require.resolve(path)] = { exports, loaded: true } as NodeJS.Module);
  stub("next/cache", { revalidateTag: () => {}, unstable_cache: (fn: unknown) => fn });
  stub("../../src/lib/audit", { audit: async () => {} });
  stub("../../src/lib/errors", { reportError: () => "ref", errorMessage: String });
  stub("../../src/lib/rate-limit", { rateLimit: async () => ({ ok: !limited, retryMinutes: 3 }) });
  stub("../../src/lib/admin-data/server", {
    getRecord: async () => record,
    updateRecord: async (_u: unknown, _d: unknown, _id: string, values: unknown) => {
      if (updateFails) throw new Error("down");
      updates.push(values);
      return { ok: true };
    },
  });
  stub("../../src/lib/email", {
    appUrl: (p = "") => `https://portal.example${p}`,
    emailAssetUrl: (p: string) => `https://portal.example${p}`,
    emailProvider: () => (provider ? { name: "resend" } : null),
    sendEmail: async (m: Record<string, unknown>) => (mails.push(m), sendOk ? { ok: true } : { ok: false, error: "smtp secret detail" }),
  });
  stub("../../src/sanity/content", { getSiteSettings: async () => ({ portalName: "Portal", supportEmail: "help@example.com" }) });
  replies = await import("@/lib/contact-replies");
});
beforeEach(() => {
  record = { id: "m1", email: "pat@example.com", name: "Pat", status: "new", message: "Hi <b>there</b>\nSecond line" };
  mails = [];
  updates = [];
  sendOk = provider = true;
  limited = updateFails = false;
});
const user = { id: "u1", name: "Sam", email: "sam@example.com" } as never;
const good = { subject: "Re: Your message", message: "First.\n\nSecond <i>part</i>." };
const reply = (input: Record<string, unknown> = good) => replies.replyToMessage(user, "m1", input);

test("a reply goes to the address on the message, whatever the request says", async () => {
  const r = await reply({ ...good, to: "evil@example.com", email: "evil@example.com" });
  assert.ok(r.ok);
  assert.equal(mails.length, 1);
  const m = mails[0]!;
  assert.equal(m.to, "pat@example.com");
  assert.equal(m.replyTo, BRANDING.contactReplyTo || "help@example.com");
  assert.equal(m.replyToName, `${BRANDING.brandName} Support`);
  assert.equal(m.kind, "contact.reply");
  assert.deepEqual(m.reply, { messageId: "m1", text: good.message, by: "Sam" });
});

test("typed text and the quoted message are escaped", async () => {
  await reply();
  const html = String(mails[0]!.html), text = String(mails[0]!.text);
  for (const body of [html, text]) assert.ok(body.includes("Support has replied to your message") && body.indexOf("View the reply below.") < body.indexOf("Second "));
  assert.ok(html.includes("Second &lt;i&gt;part&lt;/i&gt;."));
  assert.ok(html.includes("Hi &lt;b&gt;there&lt;/b&gt;<br>Second line"));
  assert.ok(text.includes("> Hi <b>there</b>\n> Second line"));
});

test("status: new becomes in progress, resolve resolves, others stay", async () => {
  await reply();
  await reply({ ...good, resolve: true });
  record!.status = "resolved";
  await reply();
  assert.deepEqual(updates, [{ status: "in_progress" }, { status: "resolved" }]);
});

test("nothing is sent for an empty, too long, rate-limited or missing message", async () => {
  for (const bad of [{}, { ...good, message: "  " }, { ...good, subject: "x".repeat(151) }, { ...good, message: "x".repeat(10_001) }]) {
    const r = await reply(bad);
    assert.ok(!r.ok && r.status === 400 && r.errors);
  }
  limited = true;
  assert.equal(((await reply()) as { status?: number }).status, 429);
  limited = false;
  record = null;
  assert.equal(((await reply()) as { status?: number }).status, 404);
  assert.equal(mails.length, 0);
});

test("a failed send is reported and leaves the status alone", async () => {
  sendOk = false;
  const r = await reply();
  assert.ok(!r.ok && r.status === 502 && !r.error.includes("secret"));
  assert.equal(updates.length, 0);
});

test("without an email provider it says so and leaves the status alone", async () => {
  provider = false;
  const r = await reply();
  assert.ok(r.ok && /Not sent/.test(r.message));
  assert.equal(updates.length, 0);
});

test("a status problem after sending still counts as sent", async () => {
  updateFails = true;
  const r = await reply();
  assert.ok(r.ok && /Reply sent, but/.test(r.message));
});

test("subjects and line endings", () => {
  assert.equal(replySubject("pricing"), "Re: Your message (Pricing)");
  assert.equal(replySubject("general"), "Re: Your message");
  assert.equal(replySubject(null), "Re: Your message");
  assert.equal(checkReply({ subject: "a", message: "x\r\ny " }).value.message, "x\ny");
});
