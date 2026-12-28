import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fromLocalInput, productsCovered, promotionStatus, toLocalInput } from "@/lib/promotion-edit";

describe("promotions editor", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const past = "2026-12-01T00:00:00.000Z", future = "2027-01-05T00:00:00.000Z";

  it("works out the status", () => {
    const status = (active: boolean, startsAt: string | null, endsAt: string | null) => promotionStatus({ active, startsAt, endsAt }, now);
    assert.equal(status(true, null, null), "running");
    assert.equal(status(true, past, future), "running");
    assert.equal(status(true, future, null), "scheduled");
    assert.equal(status(true, null, past), "ended");
    assert.equal(status(false, null, null), "off");
  });

  it("counts products, not options, and needs both a category and SKU match when both are set", () => {
    const items = [
      { store: "a", productId: 1, name: "One - S", sku: "ONE-S", categories: ["covers"] },
      { store: "a", productId: 1, name: "One - L", sku: "ONE-L", categories: ["covers"] },
      { store: "a", productId: 2, name: "Two", sku: "TWO", categories: ["mounts"] },
    ];
    const count = (categories: string[], skus: string[]) => productsCovered(items, { brands: [], categories, skus });
    assert.equal(count([], []), 2);
    assert.equal(count(["covers"], []), 1);
    assert.equal(count([], ["two", "one-s"]), 2);
    assert.equal(count(["covers"], ["two"]), 0);
  });

  it("round-trips dates through the date field", () => {
    assert.equal(fromLocalInput(toLocalInput(future)), future);
    assert.equal(toLocalInput(null), "");
    assert.equal(fromLocalInput(""), null);
  });
});
