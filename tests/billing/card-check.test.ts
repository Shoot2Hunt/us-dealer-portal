import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { declineMessage, parseDirectResponse } from "@/lib/authnet";

// A liveMode card check's direct response: 1 response code, 3 reason code, 4 text, 6 AVS, 39 CVV.
const fields = (reason: string, avs: string, cvv: string, code = "2") => {
  const f = Array.from({ length: 40 }, () => "");
  [f[0], f[2], f[3], f[5], f[38]] = [code, reason, "This transaction has been declined.", avs, cvv];
  return f;
};

describe("saved card check", () => {
  it("reads the default comma-separated response", () => {
    const d = parseDirectResponse(fields("27", "N", "M").join(","));
    assert.deepEqual(d && [d.responseCode, d.reasonCode, d.avs, d.cvv], ["2", "27", "N", "M"]);
    assert.match(declineMessage(d)!, /billing address doesn't match/);
  });

  it("reads a response with another delimiter and quotes around each field", () => {
    const d = parseDirectResponse(`"${fields("65", "Y", "N").join(`"|"`)}"`);
    assert.equal(d?.reasonCode, "65");
    assert.match(declineMessage(d)!, /security code/);
  });

  it("falls back to a bank decline, and says nothing for an approval", () => {
    assert.match(declineMessage(parseDirectResponse(fields("2", "Y", "M").join(",")))!, /bank declined/);
    assert.equal(declineMessage(parseDirectResponse(fields("1", "Y", "M", "1").join(","))), null);
    assert.equal(parseDirectResponse(undefined), null);
  });
});
