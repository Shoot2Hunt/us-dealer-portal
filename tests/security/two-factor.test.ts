import "./setup";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  base32Encode,
  currentStep,
  decryptSecret,
  encryptSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  newRecoveryCodes,
  newTotpSecret,
  totpCode,
  verifyTotp,
} from "@/lib/auth/totp";

// RFC 6238 appendix B test secret (SHA-1).
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

describe("authenticator codes (TOTP)", () => {
  it("matches the RFC 6238 test vectors", () => {
    // RFC values are 8 digits; the last 6 are the 6-digit codes.
    assert.equal(totpCode(RFC_SECRET, currentStep(59_000)), "287082");
    assert.equal(totpCode(RFC_SECRET, currentStep(1_111_111_109_000)), "081804");
    assert.equal(totpCode(RFC_SECRET, currentStep(1_234_567_890_000)), "005924");
  });

  it("accepts the current code and one step of clock drift, nothing older", () => {
    const now = Date.now();
    const step = currentStep(now);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step), null, now), step);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), null, now), step - 1);
    assert.equal(verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 3), null, now), null);
  });

  it("refuses a code that was already used (replay)", () => {
    const now = Date.now();
    const code = totpCode(RFC_SECRET, currentStep(now));
    const used = verifyTotp(RFC_SECRET, code, null, now);
    assert.notEqual(used, null);
    assert.equal(verifyTotp(RFC_SECRET, code, used, now), null);
  });

  it("refuses malformed codes", () => {
    for (const code of ["", "12345", "1234567", "abcdef", "12345a", "123 45"]) {
      assert.equal(verifyTotp(RFC_SECRET, code), null, JSON.stringify(code));
    }
  });

  it("makes a different 160-bit secret each time", () => {
    const a = newTotpSecret();
    assert.equal(a.length, 32);
    assert.notEqual(a, newTotpSecret());
  });
});

describe("2FA secret encryption at rest", () => {
  it("round-trips and never stores the secret in plain text", () => {
    const secret = newTotpSecret();
    const stored = encryptSecret(secret);
    assert.ok(!stored.includes(secret));
    assert.notEqual(stored, encryptSecret(secret), "a fresh IV each time");
    assert.equal(decryptSecret(stored), secret);
  });

  it("refuses a tampered value", () => {
    const [v, iv, tag, data] = encryptSecret(newTotpSecret()).split(".");
    const flipped = Buffer.from(data, "base64url");
    flipped[0] ^= 1;
    assert.throws(() => decryptSecret([v, iv, tag, flipped.toString("base64url")].join(".")));
    assert.throws(() => decryptSecret("plain-text-secret"));
  });

  it("can't be read with another SESSION_SECRET", () => {
    const stored = encryptSecret(newTotpSecret());
    const saved = process.env.SESSION_SECRET;
    try {
      process.env.SESSION_SECRET = "a-completely-different-secret-of-32-plus-characters";
      assert.throws(() => decryptSecret(stored));
    } finally {
      process.env.SESSION_SECRET = saved;
    }
  });
});

describe("recovery codes", () => {
  it("are stored only as hashes, and match however they're typed", () => {
    const { codes, hashes } = newRecoveryCodes();
    assert.equal(new Set(codes).size, codes.length, "no duplicates");
    for (const [i, code] of codes.entries()) {
      assert.ok(!hashes[i].includes(code.replace(/-/g, "")));
      assert.equal(hashRecoveryCode(code.toUpperCase().replace(/-/g, " ")), hashes[i]);
      assert.ok(looksLikeRecoveryCode(code));
    }
    assert.equal(looksLikeRecoveryCode("123456"), false);
  });
});
