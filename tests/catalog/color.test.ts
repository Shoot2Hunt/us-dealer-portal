import { test } from "node:test";
import assert from "node:assert/strict";
import { FORMATS, fromHex, toHex } from "@/lib/color";

const as = (name: string) => FORMATS.find((f) => f.name === name)!;

test("a color reads the same in every format", () => {
  const c = fromHex("#eb4034")!;
  assert.deepEqual(FORMATS.map((f) => f.write(c)), ["235, 64, 52", "0%, 73%, 78%, 8%", "4°, 78%, 92%", "4°, 82%, 56%"]);
  assert.equal(toHex(as("RGB").read("235, 64, 52")!), "#eb4034");
  assert.equal(toHex(as("RGB").read("rgb(235 64 52)")!), "#eb4034");
});

test("hex survives the round trip", () => {
  for (const hex of ["#000000", "#ffffff", "#808080", "#ff0000", "#00ff00", "#0000ff", "#ff00ff", "#b4532a", "#1d5fbf", "#010203"]) assert.equal(toHex(fromHex(hex)!), hex);
  assert.equal(toHex(fromHex("abc")!), "#aabbcc");
});

test("typed colors land where they should", () => {
  assert.equal(toHex(as("HSL").read("120, 100%, 50%")!), "#00ff00");
  assert.equal(toHex(as("HSV").read("360°, 100%, 100%")!), "#ff0000");
  assert.equal(toHex(as("CMYK").read("0, 0, 0, 100")!), "#000000");
  assert.equal(toHex(as("HSL").read("0, 0, 100")!), "#ffffff");
});

test("half-typed colors are ignored", () => {
  for (const f of FORMATS) for (const bad of ["", "12", "1, 2", "-1, 2, 3, 4", "1;2;3;4;5"]) assert.equal(f.read(bad), null, `${f.name} ${bad}`);
  for (const bad of ["", "#12", "#gggggg", "#1234567"]) assert.equal(fromHex(bad), null, bad);
});
