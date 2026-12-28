import "./setup";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { IDLE_MS, readSession, REMEMBER_DAYS, SESSION_COOKIE, signSession } from "@/lib/auth/token";
import type { Role } from "@/lib/auth/roles";

const SITE = "https://portal.example.com";

async function request(path: string, opts: { method?: string; role?: Role; seen?: number; cookie?: string; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { host: new URL(SITE).host, ...opts.headers };
  const cookie = opts.cookie ?? (opts.role ? await signSession({ sub: "user-1", role: opts.role, seen: opts.seen }) : undefined);
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`;
  return proxy(new NextRequest(new URL(path, SITE), { method: opts.method ?? "GET", headers }));
}

const passedThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";
const redirectedTo = (res: Response) => {
  const loc = res.headers.get("location");
  return loc ? new URL(loc).pathname : null;
};

describe("proxy: sign-in gate", () => {
  it("sends signed-out visitors to /login, remembering where they were going", async () => {
    const res = await request("/admin/orders");
    assert.equal(redirectedTo(res), "/login");
    assert.equal(new URL(res.headers.get("location")!).searchParams.get("next"), "/admin/orders");
  });

  it("answers 401 for signed-out API calls", async () => {
    for (const path of ["/api/checkout", "/api/admin/data/dealers", "/api/inventory", "/api/license-documents/abc"]) {
      assert.equal((await request(path)).status, 401, path);
    }
  });

  it("treats a forged cookie as signed out", async () => {
    assert.equal((await request("/api/inventory", { cookie: "eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4Iiwicm9sZSI6InN1cGVyX2FkbWluIn0." })).status, 401);
  });

  it("keeps dealers out of /admin", async () => {
    assert.equal(redirectedTo(await request("/admin", { role: "dealer" })), "/inventory");
    assert.equal(redirectedTo(await request("/admin/settings/payments", { role: "dealer" })), "/inventory");
  });

  it("lets admins into /admin", async () => {
    assert.ok(passedThrough(await request("/admin", { role: "brand_admin" })));
  });

  it("signs out idle sessions and clears the cookie", async () => {
    const res = await request("/api/inventory", { role: "admin", seen: Date.now() - IDLE_MS - 60_000 });
    assert.equal(res.status, 401);
    assert.match(res.headers.get("set-cookie") ?? "", new RegExp(`${SESSION_COOKIE}=;`));
    const page = await request("/inventory", { role: "admin", seen: Date.now() - IDLE_MS - 60_000 });
    assert.equal(new URL(page.headers.get("location")!).searchParams.get("reason"), "idle");
  });

  it("keeps a remembered session signed in for its full 90 days, however long it's idle", async () => {
    const DAY = 864e5;
    const exp = Math.floor((Date.now() + 5 * DAY) / 1000); // signed in 85 days ago
    const cookie = await signSession({ sub: "user-1", role: "dealer", rm: true, seen: Date.now() - (REMEMBER_DAYS - 5) * DAY, exp });
    const res = await request("/inventory", { cookie });
    assert.ok(passedThrough(res));
    // The refreshed cookie is still a remembered one, with the same end date.
    const setCookie = res.headers.get("set-cookie") ?? "";
    const refreshed = await readSession(new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(setCookie)?.[1]);
    assert.equal(refreshed?.rm, true);
    assert.equal(refreshed?.exp, exp);
    assert.ok(Number(/Max-Age=(\d+)/i.exec(setCookie)?.[1]) > 4 * 86_400);
  });

  it("leaves public pages open", async () => {
    for (const path of ["/login", "/request-access", "/forgot-password", "/legal/terms", "/api/webhooks/woo/main"]) {
      assert.ok(passedThrough(await request(path)), path);
    }
  });

  it("doesn't treat look-alike paths as public", async () => {
    for (const path of ["/loginx", "/login-admin", "/legalese", "/api/webhooksx", "/api/cronjob"]) {
      assert.equal(passedThrough(await request(path)), false, path);
    }
  });
});

describe("proxy: cross-site request forgery", () => {
  const signedIn = { role: "admin" as Role, method: "POST" };

  it("blocks API writes from another website", async () => {
    const bySecFetch = await request("/api/checkout", { ...signedIn, headers: { "sec-fetch-site": "cross-site" } });
    assert.equal(bySecFetch.status, 403);
    const byOrigin = await request("/api/admin/data/dealers", { ...signedIn, headers: { origin: "https://evil.example" } });
    assert.equal(byOrigin.status, 403);
    const badOrigin = await request("/api/checkout", { ...signedIn, headers: { origin: "not a url" } });
    assert.equal(badOrigin.status, 403);
  });

  it("blocks look-alike origins", async () => {
    for (const origin of [`${SITE}.evil.example`, "https://evil-portal.example.com", "https://portal.example.com.evil.example"]) {
      assert.equal((await request("/api/checkout", { ...signedIn, headers: { origin } })).status, 403, origin);
    }
  });

  it("allows same-site writes and reads from anywhere", async () => {
    assert.ok(passedThrough(await request("/api/checkout", { ...signedIn, headers: { origin: SITE, "sec-fetch-site": "same-origin" } })));
    assert.ok(passedThrough(await request("/api/inventory", { role: "admin", headers: { "sec-fetch-site": "cross-site" } })));
  });

  it("doesn't block signed server-to-server endpoints (they check their own signatures)", async () => {
    const res = await request("/api/webhooks/woo/main", { method: "POST", headers: { origin: "https://store.example" } });
    assert.ok(passedThrough(res));
  });
});
