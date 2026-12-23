import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { passwordStrength } from "@/lib/auth/password-strength";

const policy = { min: 10, blockCommon: true, email: "jane.dealer@example.com" };
const score = (pw: string) => passwordStrength(pw, policy).score;

describe("password strength meter", () => {
  it("won't pass anything the server rejects", () => {
    assert.equal(score("short1!"), 0); // under the minimum
    assert.equal(score("password123"), 0); // on the common list
    assert.equal(score("aaaaaaaaaaaa"), 0); // one character repeated
    assert.equal(score("jane.dealer-2026!"), 0); // contains the email name
    assert.equal(score(" padded-password "), 0); // leading/trailing space
  });

  it("ranks predictable passwords below varied ones", () => {
    assert.ok(score("abcdefgh12") <= 2, "keyboard runs are weak");
    assert.ok(score("Tr0ub4dor&3x") >= 3, "mixed characters at a decent length");
    assert.equal(score("correct horse battery staple"), 4, "a four-word passphrase");
  });

  it("lists the server's rules and says what's missing", () => {
    const s = passwordStrength("abc", policy);
    assert.deepEqual(s.rules.map((r) => r.ok), [false, true, true]);
    assert.match(s.tips[0]!, /Add 7 more characters/);
  });
});
