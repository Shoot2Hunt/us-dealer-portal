import "./setup";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { safeNext } from "@/lib/auth/safe-next";
import { sanitizePageHtml, sanitizeProductHtml } from "@/lib/sanitize";
import { verifyWooSignature } from "@/lib/woo/webhook";
import { isCronRequest } from "@/lib/cron";

describe("?next= after sign-in (open redirect)", () => {
  it("keeps same-site paths", () => {
    assert.equal(safeNext("/admin/orders"), "/admin/orders");
    assert.equal(safeNext("/inventory?brand=a#top"), "/inventory?brand=a#top");
  });

  it("drops anything that could leave the site", () => {
    for (const next of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "javascript:alert(1)",
      "evil.example",
      "",
      `/${"a".repeat(600)}`,
    ]) {
      assert.equal(safeNext(next), "", JSON.stringify(next));
    }
  });
});

describe("HTML sanitizing (XSS)", () => {
  const ATTACKS = [
    "<script>alert(1)</script>",
    '<img src="x" onerror="alert(1)">',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<iframe src="https://evil.example/"></iframe>',
    '<iframe src="javascript:alert(1)"></iframe>',
    '<svg onload="alert(1)"></svg>',
    '<div onclick="alert(1)">x</div>',
    '<object data="x.swf"></object>',
    '<form action="https://evil.example"><input name="password"></form>',
    "<style>body{display:none}</style>",
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  ];
  const dangerous = /<script|<iframe[^>]*evil|<object|<form|<meta|<style|\son\w+=|javascript:/i;

  for (const [name, clean] of [
    ["product descriptions", (h: string) => sanitizeProductHtml(h) ?? ""],
    ["custom pages", sanitizePageHtml],
  ] as const) {
    it(`strips script from ${name}`, () => {
      for (const attack of ATTACKS) assert.doesNotMatch(clean(attack), dangerous, attack);
    });
  }

  it("keeps ordinary formatting and allowed video players", () => {
    assert.match(sanitizeProductHtml("<p><strong>Bold</strong></p>") ?? "", /<strong>Bold<\/strong>/);
    assert.match(sanitizeProductHtml('<iframe src="https://www.youtube-nocookie.com/embed/abc"></iframe>') ?? "", /youtube-nocookie/);
  });

  it("links can't reach back into the portal tab (reverse tabnabbing)", () => {
    assert.match(sanitizeProductHtml('<a href="https://x.example">x</a>') ?? "", /rel="noopener noreferrer"/);
    assert.match(sanitizePageHtml('<a href="https://x.example" target="_blank" rel="opener">x</a>'), /rel="noopener noreferrer"/);
  });

  it("product images can't use data: URLs", () => {
    assert.doesNotMatch(sanitizeProductHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=">') ?? "", /data:/);
  });
});

describe("WooCommerce webhook signatures", () => {
  const secret = "store-webhook-secret";
  const body = '{"id":42}';
  const sign = (b: string, s = secret) => createHmac("sha256", s).update(b, "utf8").digest("base64");

  it("accepts the store's signature", () => {
    assert.ok(verifyWooSignature(body, sign(body), secret));
  });

  it("refuses missing, wrong or replayed-on-another-body signatures", () => {
    assert.equal(verifyWooSignature(body, null, secret), false);
    assert.equal(verifyWooSignature(body, "", secret), false);
    assert.equal(verifyWooSignature(body, sign(body, "other-secret"), secret), false);
    assert.equal(verifyWooSignature('{"id":43}', sign(body), secret), false);
  });

  it("refuses everything when the store has no secret set", () => {
    assert.equal(verifyWooSignature(body, sign(body, ""), ""), false);
  });
});

describe("cron endpoints", () => {
  const cron = (auth?: string) => new NextRequest("https://portal.example.com/api/cron/sync", { headers: auth ? { authorization: auth } : {} });

  it("accept only the cron secret", () => {
    assert.ok(isCronRequest(cron("Bearer test-cron-secret")));
    for (const auth of [undefined, "Bearer wrong", "test-cron-secret", "Bearer test-cron-secret2", "bearer test-cron-secret"]) {
      assert.equal(isCronRequest(cron(auth)), false, String(auth));
    }
  });

  it("refuse everything when CRON_SECRET isn't set", () => {
    const saved = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      assert.equal(isCronRequest(cron("Bearer ")), false);
      assert.equal(isCronRequest(cron("Bearer undefined")), false);
    } finally {
      process.env.CRON_SECRET = saved;
    }
  });
});
