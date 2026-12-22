import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addDays, autoDebitDate, balanceOf } from "@/lib/invoice-math";

const order = { total: "100.00" };
const pay = (status: string, amount: string) => ({ status, amount }) as Parameters<typeof balanceOf>[1][number];

describe("balance owed", () => {
  it("is the total minus what's paid or clearing; invoice placeholders don't count as paid", () => {
    assert.equal(balanceOf(order, [pay("invoiced", "100.00")]).balance, 10000);
    assert.equal(balanceOf(order, [pay("captured", "40.00"), pay("pending_settlement", "10.00"), pay("invoiced", "50.00")]).balance, 5000);
  });

  it("an admin adjustment lowers what's owed (positive) or raises it (negative)", () => {
    assert.equal(balanceOf(order, [pay("invoiced", "75.00"), pay("adjustment", "25.00")]).balance, 7500);
    assert.equal(balanceOf(order, [pay("invoiced", "120.00"), pay("adjustment", "-20.00")]).balance, 12000);
    assert.equal(balanceOf(order, [pay("adjustment", "-20.00")]).adjusted, -2000);
  });

  it("never goes below zero", () => {
    assert.equal(balanceOf(order, [pay("captured", "100.00"), pay("adjustment", "5.00")]).balance, 0);
  });

  it("ignores declined, voided, returned and superseded rows", () => {
    for (const s of ["declined", "voided", "returned", "superseded"]) assert.equal(balanceOf(order, [pay(s, "100.00")]).balance, 10000, s);
  });
});

describe("auto-debit date", () => {
  it("is the due date plus the days after it", () => {
    assert.equal(autoDebitDate("2027-01-20", { autoDebitDaysAfterDue: 2 }), "2027-01-22");
    assert.equal(autoDebitDate("2027-01-20", { autoDebitDaysAfterDue: 0 }), "2027-01-20");
  });

  it("crosses month and year ends", () => {
    assert.equal(autoDebitDate("2026-12-31", { autoDebitDaysAfterDue: 2 }), "2027-01-02");
    assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  });
});
