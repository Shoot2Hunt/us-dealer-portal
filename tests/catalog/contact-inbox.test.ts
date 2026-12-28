import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

/** Emails that come back from people: who may post them, which message they belong to, and what is kept. */

process.env.SESSION_SECRET = "test-secret";
process.env.MAILGUN_DOMAIN = "mg.example.com";
process.env.MAILGUN_WEBHOOK_SIGNING_KEY = "sign-key";

const ID = "0b6f3f1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
let inbox: typeof import("@/lib/contact-inbox");
let POST: (req: never) => Promise<Response>;
const keys = new Set<string>();
let saved: Record<string, unknown>[] = [], updates: Record<string, unknown>[] = [], mails: Record<string, unknown>[] = [];
let down = false;

before(async () => {
  const stub = (path: string, exports: object) => (require.cache[require.resolve(path)] = { exports, loaded: true } as NodeJS.Module);
  stub("../../src/lib/errors", { reportError: () => "ref" });
  stub("../../src/lib/rate-limit", { rateLimit: async () => ({ ok: true, retryMinutes: 0 }) });
  stub("../../src/lib/email", { appUrl: (p: string) => `https://p.example${p}`, sendEmail: async (m: Record<string, unknown>) => (mails.push(m), { ok: true }) });
  const schema = await import("@/lib/db/schema");
  type Row = Record<string, unknown> & { emailKey: string };
  const run = (fn: () => unknown) => ({ then: (ok: (v: unknown) => void, no: (e: unknown) => void) => { try { ok(fn()); } catch (e) { no(e); } } });
  stub("../../src/lib/db", {
    ...schema,
    db: () => ({
      insert: () => ({ values: (v: Row) => ({ onConflictDoNothing: () => ({ returning: () => run(() => {
        if (down) throw new Error("down");
        if (keys.has(v.emailKey)) return [];
        keys.add(v.emailKey);
        saved.push(v);
        return [{ id: saved.length }];
      }) }) }) }),
      update: () => ({ set: (v: Record<string, unknown>) => ({ where: () => run(() => updates.push(v)) }) }),
      batch: async (qs: PromiseLike<unknown>[]) => { const out = []; for (const q of qs) out.push(await q); return out; },
      select: () => ({ from: () => ({ where: async () => [{ name: "Pat Doe" }] }) }),
    }),
  });
  inbox = await import("@/lib/contact-inbox");
  ({ POST } = (await import("@/app/api/webhooks/mailgun/route")) as never);
});
beforeEach(() => {
  keys.clear();
  saved = [];
  updates = [];
  mails = [];
  down = false;
});

const headers = (...extra: string[][]) => JSON.stringify([["Message-Id", "<abc@mail>"], ...extra]);
function post(fields: Record<string, string | File> = {}, key = "sign-key") {
  const timestamp = String(Math.floor(Date.now() / 1000)), token = "tok";
  const form = new FormData();
  const all = { timestamp, token, signature: createHmac("sha256", key).update(timestamp + token).digest("hex"), recipient: inbox.replyAddress(ID)!, from: "Pat Doe <pat@example.com>", subject: "Re: Your message", "body-plain": "Thanks!\n\n> quoted", "stripped-text": "Thanks!", "message-headers": headers(), ...fields };
  for (const [k, v] of Object.entries(all)) form.set(k, v);
  return POST(new Request("https://p.example/api/webhooks/mailgun", { method: "POST", body: form }) as never);
}

test("a reply address fits in an email, survives lost capitals, and can't be made up", () => {
  const a = inbox.replyAddress(ID)!;
  assert.ok(a.split("@")[0]!.length <= 64);
  assert.equal(inbox.messageIdFrom(a.toUpperCase()), ID);
  assert.equal(inbox.messageIdFrom(a.replace("0b6f", "1b6f")), null);
  assert.equal(inbox.messageIdFrom(`reply+${ID}.@mg.example.com`), null);
  assert.equal(inbox.replyAddress("old-id"), null);
});

test("without the signing key nothing is issued or accepted", async () => {
  delete process.env.MAILGUN_WEBHOOK_SIGNING_KEY;
  try {
    assert.equal(inbox.replyAddress(ID), null);
    assert.equal(inbox.verifyMailgunSignature({ timestamp: String(Date.now() / 1000), token: "t", signature: createHmac("sha256", "x").update("").digest("hex") }), false);
  } finally {
    process.env.MAILGUN_WEBHOOK_SIGNING_KEY = "sign-key";
  }
});

test("a real answer is saved without the quoted part, reopens the message and tells staff", async () => {
  assert.equal((await post()).status, 200);
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0]!.messageId, saved[0]!.fromEmail, saved[0]!.text], [ID, "pat@example.com", "Thanks!"]);
  assert.equal(updates[0]!.status, "new");
  assert.equal(mails.length, 1);
  assert.ok(String(mails[0]!.text).includes(`/admin/messages/${ID}`));
  assert.notEqual(mails[0]!.to, "pat@example.com");
});

test("the same email twice is kept and announced once", async () => {
  await post();
  assert.equal((await post()).status, 200);
  assert.equal(saved.length, 1);
  assert.equal(mails.length, 1);
});

test("forged, stale and unknown posts are refused", async () => {
  assert.equal((await post({}, "wrong-key")).status, 401);
  const old = String(Math.floor(Date.now() / 1000) - 90_000);
  assert.equal((await post({ timestamp: old, signature: createHmac("sha256", "sign-key").update(old + "tok").digest("hex") })).status, 401);
  assert.equal((await post({ recipient: `reply+${ID}.${"0".repeat(20)}@mg.example.com` })).status, 406);
  assert.equal(saved.length, 0);
});

test("if it can't be saved, Mailgun is asked to try again", async () => {
  down = true;
  assert.equal((await post()).status, 500);
  assert.equal(mails.length, 0);
});

test("an out-of-office is shown but doesn't reopen or notify", async () => {
  await post({ "message-headers": headers(["Auto-Submitted", "auto-replied"]) });
  assert.equal(saved[0]!.auto, true);
  assert.equal(updates.length + mails.length, 0);
});

test("file names are noted, either way Mailgun lists them", async () => {
  await post({ attachments: JSON.stringify([{ name: "a.pdf", url: "https://x" }]), "attachment-1": new File(["x"], "b.png") });
  assert.deepEqual(saved[0]!.attachments, ["a.pdf", "b.png"]);
});
