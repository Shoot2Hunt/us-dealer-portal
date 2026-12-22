import { TEST_SECRET } from "./setup";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { IDLE_MS, readSession, readTwoFactorTicket, signSession, signTwoFactorTicket } from "@/lib/auth/token";

const key = (s: string) => new TextEncoder().encode(s);
const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

describe("session cookie (JWT)", () => {
  it("round-trips a valid session", async () => {
    const token = await signSession({ sub: "user-1", role: "dealer", v: 3 });
    const s = await readSession(token);
    assert.equal(s?.sub, "user-1");
    assert.equal(s?.role, "dealer");
    assert.equal(s?.v, 3);
  });

  it("rejects a missing or garbage cookie", async () => {
    assert.equal(await readSession(undefined), null);
    assert.equal(await readSession(""), null);
    assert.equal(await readSession("not.a.jwt"), null);
  });

  it("rejects a token whose payload was edited (dealer → super_admin)", async () => {
    const token = await signSession({ sub: "user-1", role: "dealer" });
    const [header, , sig] = token.split(".");
    const forged = `${header}.${b64url({ sub: "user-1", role: "super_admin", v: 0, seen: Date.now(), exp: Math.floor(Date.now() / 1000) + 3600 })}.${sig}`;
    assert.equal(await readSession(forged), null);
  });

  it("rejects a token signed with another secret", async () => {
    const token = await new SignJWT({ role: "super_admin", seen: Date.now() })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("attacker")
      .setExpirationTime("1h")
      .sign(key("some-other-secret-that-is-also-32-characters-long"));
    assert.equal(await readSession(token), null);
  });

  it('rejects an unsigned token (alg "none")', async () => {
    const forged = `${b64url({ alg: "none", typ: "JWT" })}.${b64url({ sub: "attacker", role: "super_admin", seen: Date.now() })}.`;
    assert.equal(await readSession(forged), null);
  });

  it("rejects an expired token", async () => {
    const token = await new SignJWT({ role: "admin", seen: Date.now() })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 10)
      .sign(key(TEST_SECRET));
    assert.equal(await readSession(token), null);
  });

  it("signs out after inactivity, unless Remember me was ticked", async () => {
    const seen = Date.now() - IDLE_MS - 60_000;
    assert.equal(await readSession(await signSession({ sub: "u", role: "admin", seen })), null);
    assert.ok(await readSession(await signSession({ sub: "u", role: "admin", seen }), { allowIdle: true }));
    assert.ok(await readSession(await signSession({ sub: "u", role: "admin", seen, rm: true })));
  });

  it("refuses to sign with a short or missing SESSION_SECRET", async () => {
    const saved = process.env.SESSION_SECRET;
    try {
      process.env.SESSION_SECRET = "too-short";
      await assert.rejects(signSession({ sub: "u", role: "dealer" }));
      delete process.env.SESSION_SECRET;
      await assert.rejects(signSession({ sub: "u", role: "dealer" }));
    } finally {
      process.env.SESSION_SECRET = saved;
    }
  });
});

describe("two-step sign-in ticket", () => {
  it("a 2FA ticket (password right, code not yet entered) is not a session", async () => {
    const ticket = await signTwoFactorTicket({ sub: "user-1", v: 0, next: "/admin" });
    assert.equal(await readSession(ticket), null);
    assert.equal((await readTwoFactorTicket(ticket))?.sub, "user-1");
  });

  it("a session is not a 2FA ticket", async () => {
    const session = await signSession({ sub: "user-1", role: "admin" });
    assert.equal(await readTwoFactorTicket(session), null);
  });
});
