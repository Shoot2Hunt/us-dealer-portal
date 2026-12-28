import { test } from "node:test";
import assert from "node:assert/strict";
import { axisTicks, change } from "@/lib/stats-shared";

test("axis steps are round and reach the highest value", () => {
  assert.deepEqual(axisTicks(1), [0, 1]);
  assert.deepEqual(axisTicks(7), [0, 2, 4, 6, 8]);
  assert.deepEqual(axisTicks(130), [0, 50, 100, 150]);
  for (const max of [0, 0.4, 3, 99, 1234.56, 87_000]) {
    const t = axisTicks(max);
    assert.ok(t.at(-1)! >= max && t.length >= 2 && t.length <= 6, String(max));
  }
});

test("change against the period before", () => {
  assert.equal(change(0, 0), null);
  assert.deepEqual(change(5, 0), { text: "New", up: true });
  assert.deepEqual(change(150, 100), { text: "▲ 50%", up: true });
  assert.deepEqual(change(50, 100), { text: "▼ 50%", up: false });
  assert.deepEqual(change(100, 100), { text: "No change", up: null });
});
