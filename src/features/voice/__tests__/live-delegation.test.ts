import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { delegationStep, HEARD_SETTLE_MS, MAX_HOLD_WAIT_MS, MAX_SETTLE_WAIT_MS, type DelegationSignals } from "../live-delegation";

const step = (signals: Partial<DelegationSignals>) =>
  delegationStep({ now: 10_000, receivedAt: 10_000, holding: false, lastHeardAt: undefined, hasWords: false, ...signals });

describe("delegationStep", () => {
  it("waits while the key is held: the sentence is not finished", () => {
    assert.equal(step({ holding: true, hasWords: true, lastHeardAt: 5_000 }), "wait");
  });

  it("waits while words are still arriving", () => {
    assert.equal(step({ hasWords: true, lastHeardAt: 10_000 - HEARD_SETTLE_MS + 1 }), "wait");
  });

  it("sends once the words have settled", () => {
    assert.equal(step({ hasWords: true, lastHeardAt: 10_000 - HEARD_SETTLE_MS }), "send");
  });

  it("waits for words that have not arrived yet: the notice can come first", () => {
    assert.equal(step({ hasWords: false }), "wait");
    assert.equal(step({ hasWords: false, now: 10_000 + MAX_SETTLE_WAIT_MS - 1 }), "wait");
  });

  it("gives up as empty when no words ever arrive", () => {
    assert.equal(step({ hasWords: false, now: 10_000 + MAX_SETTLE_WAIT_MS }), "empty");
  });

  it("sends what it has when words never stop arriving", () => {
    const now = 10_000 + MAX_SETTLE_WAIT_MS;
    assert.equal(step({ hasWords: true, now, lastHeardAt: now - 10 }), "send");
  });

  it("does not wait on a stuck key for ever", () => {
    assert.equal(step({ holding: true, hasWords: true, now: 10_000 + MAX_HOLD_WAIT_MS }), "send");
    assert.equal(step({ holding: true, hasWords: false, now: 10_000 + MAX_HOLD_WAIT_MS }), "empty");
  });
});
