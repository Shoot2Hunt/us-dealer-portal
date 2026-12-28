import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CatalogItem } from "@/lib/catalog";
import { suggestItems } from "@/lib/item-suggest";

const item = (productId: number, name: string, sku: string, more: Partial<CatalogItem> = {}) =>
  ({ id: productId * 100 + (more.variationId ?? 0), store: "main", brandName: "Unknown", productId, variationId: 0, name, sku, categories: [], inStock: true, ...more }) as CatalogItem;

const items = [
  item(1, "Hunting Reaper Cover", "HC-1"),
  item(2, "Reaper Suppressor - 6.5", "RP-65", { variationId: 1, inStock: false }),
  item(2, "Reaper Suppressor - 30", "RP-30", { variationId: 2 }),
  item(3, "Muzzle Brake", "MB-1"),
];

describe("header search suggestions", () => {
  it("lists each product once, best match first, on an option in stock", () => {
    const s = suggestItems(items, "reaper");
    assert.deepEqual(s.map((x) => [x.href, x.options]), [["/inventory/main/2?v=2", 2], ["/inventory/main/1", 1]]);
  });

  it("goes to the exact option for a SKU, even out of stock", () => {
    assert.equal(suggestItems(items, " rp-65 ")[0]?.href, "/inventory/main/2?v=1");
  });

  it("waits for two characters, respects the limit and finds nothing for nonsense", () => {
    assert.deepEqual(suggestItems(items, "r"), []);
    assert.equal(suggestItems(items, "unknown", 2).length, 2);
    assert.deepEqual(suggestItems(items, "zzz"), []);
  });
});
