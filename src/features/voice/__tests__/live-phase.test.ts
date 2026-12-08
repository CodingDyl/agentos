import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IDLE_HANG_UP_MS, inferLiveActivity, shouldHangUp, type LiveSignals } from "../live-phase";

const at = (signals: Partial<LiveSignals>) => inferLiveActivity({ now: 10_000, micLevel: 0, remoteLevel: 0, working: false, ...signals });

describe("inferLiveActivity", () => {
  it("is idle when nothing is happening", () => {
    assert.equal(at({}), "idle");
  });

  it("is speaking while GPT-Live is audible or its words just arrived", () => {
    assert.equal(at({ remoteLevel: 0.3 }), "speaking");
    assert.equal(at({ lastSaidAt: 9_700 }), "speaking");
    assert.equal(at({ lastSaidAt: 9_500 }), "idle");
  });

  it("is listening while you are audible or your words just arrived", () => {
    assert.equal(at({ micLevel: 0.2 }), "listening");
    assert.equal(at({ lastHeardAt: 9_500 }), "listening");
    assert.equal(at({ lastHeardAt: 9_300 }), "idle");
  });

  it("ignores room noise below the thresholds", () => {
    assert.equal(at({ micLevel: 0.05, remoteLevel: 0.03 }), "idle");
  });

  it("lets GPT-Live's voice win over the microphone, which also hears the speakers", () => {
    assert.equal(at({ micLevel: 0.5, remoteLevel: 0.5 }), "speaking");
  });

  it("is working between a hand-off and its answer, unless someone is talking", () => {
    assert.equal(at({ working: true }), "working");
    assert.equal(at({ working: true, micLevel: 0.4 }), "listening");
    assert.equal(at({ working: true, remoteLevel: 0.4 }), "speaking");
  });
});

describe("shouldHangUp", () => {
  const quiet = { now: 100_000 + IDLE_HANG_UP_MS, lastActiveAt: 100_000, activity: "idle" as const, holding: false };

  it("hangs up after the idle time with nothing going on", () => {
    assert.equal(shouldHangUp(quiet), true);
    assert.equal(shouldHangUp({ ...quiet, now: quiet.now - 1 }), false);
  });

  it("never hangs up while you hold the key, work is out, or someone talks", () => {
    assert.equal(shouldHangUp({ ...quiet, holding: true }), false);
    assert.equal(shouldHangUp({ ...quiet, activity: "working" }), false);
    assert.equal(shouldHangUp({ ...quiet, activity: "speaking" }), false);
    assert.equal(shouldHangUp({ ...quiet, activity: "listening" }), false);
  });
});
