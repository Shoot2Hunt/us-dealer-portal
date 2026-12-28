import "./setup";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { emailField, emailProblem } from "@/lib/email-address";

describe("email addresses", () => {
  it("accepts real addresses", () => {
    for (const email of ["name@example.com", "a.b+c@mail.shop.co.uk", "ap@store.guns.net", "x@shop.store", " Name@Example.COM "]) {
      assert.equal(emailProblem(email), null, email);
    }
    assert.equal(emailField.parse(" Name@Example.COM "), "name@example.com");
  });

  it("refuses endings that don't exist, and malformed addresses", () => {
    for (const email of ["name@example.comfdsafasafewra", "name@example.con", "name@example", "name@", "bad", "", "a b@example.com", `${"a".repeat(200)}@example.com`]) {
      assert.ok(emailProblem(email), email);
      assert.equal(emailField.safeParse(email).success, false, email);
    }
  });
});
