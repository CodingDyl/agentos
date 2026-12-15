import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addReferences, imageProblem, MAX_REFERENCES, parseLinks, remainingSlots, toggleReference } from "../reference-picker-model";

describe("parseLinks", () => {
  it("splits on lines, spaces and commas, adds https, and drops repeats", () => {
    const { urls, rejected } = parseLinks("stripe.com/pricing,\nhttps://linear.app  stripe.com/pricing");
    assert.deepEqual(urls, ["https://stripe.com/pricing", "https://linear.app/"]);
    assert.deepEqual(rejected, []);
  });
  it("rejects what is not a web address", () => {
    const { urls, rejected } = parseLinks("ftp://example.com localhost not-a-link javascript:alert(1)");
    assert.deepEqual(urls, []);
    assert.equal(rejected.length, 4);
  });
  it("is empty for blank input", () => {
    assert.deepEqual(parseLinks("  \n "), { urls: [], rejected: [] });
  });
});

describe("selection limits", () => {
  const full = Array.from({ length: MAX_REFERENCES }, (_, i) => `a${i}`);
  it("toggles an id on and off", () => {
    assert.deepEqual(toggleReference(["a"], "b"), ["a", "b"]);
    assert.deepEqual(toggleReference(["a", "b"], "a"), ["b"]);
  });
  it("will not exceed the limit, but can still remove", () => {
    assert.deepEqual(toggleReference(full, "extra"), full);
    assert.equal(toggleReference(full, "a0").length, MAX_REFERENCES - 1);
  });
  it("adds new ids and counts what did not fit", () => {
    const result = addReferences(full.slice(0, 10), ["a0", "x", "y", "z"]);
    assert.equal(result.next.length, MAX_REFERENCES);
    assert.equal(result.dropped, 1);
    assert.equal(remainingSlots(full), 0);
  });
});

describe("imageProblem", () => {
  it("accepts an image and names each problem", () => {
    assert.equal(imageProblem({ name: "a.png", type: "image/png", size: 10 }), undefined);
    assert.match(imageProblem({ name: "a.pdf", type: "application/pdf", size: 10 }) ?? "", /not an image/);
    assert.match(imageProblem({ name: "a.png", type: "image/png", size: 0 }) ?? "", /empty/);
    assert.match(imageProblem({ name: "a.png", type: "image/png", size: 26 * 1024 * 1024 }) ?? "", /25 MB/);
  });
});
