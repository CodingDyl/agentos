import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ModelRouteDecision } from "@shared/model-routing-types";
import { CALL_BLOCKER_TEXT, callBlocker, clockParts, currentChip, formatCallTime, isCallOn, meterSegments, orbWord, phaseSentence, routeLine, shortModelName } from "../home-model";

const route = (patch: Partial<ModelRouteDecision> = {}): ModelRouteDecision => ({ taskType: "plan", model: "claude-opus-5-5", effort: "high", source: "jev", reason: "A planning request.", ...patch });

describe("the call timer", () => {
  it("reads as mm:ss and keeps counting minutes past the hour", () => {
    assert.equal(formatCallTime(0), "00:00");
    assert.equal(formatCallTime(65.9), "01:05");
    assert.equal(formatCallTime(3725), "62:05");
  });

  it("never shows a broken time", () => {
    assert.equal(formatCallTime(-3), "00:00");
    assert.equal(formatCallTime(Number.NaN), "00:00");
  });
});

describe("the word over the orb", () => {
  it("says Ready when no call is on or the call is idle", () => {
    assert.equal(orbWord("off"), "Ready");
    assert.equal(orbWord("idle"), "Ready");
  });

  it("names the phase while the call is doing something", () => {
    assert.equal(orbWord("listening"), "Listening");
    assert.equal(orbWord("speaking"), "Speaking");
    assert.equal(orbWord("working"), "Working");
    assert.equal(orbWord("connecting"), "Connecting");
    assert.equal(orbWord("error"), "Error");
  });

  it("names the routed model while it works, and only then", () => {
    assert.equal(orbWord("working", route()), "opus 5.5");
    assert.equal(orbWord("speaking", route()), "Speaking");
  });

  it("shortens model ids the way a person says them", () => {
    assert.equal(shortModelName("claude-opus-5-5"), "opus 5.5");
    assert.equal(shortModelName("sonnet"), "sonnet");
    assert.equal(shortModelName("claude-sonnet-4-5-20250929"), "sonnet 4.5");
    assert.equal(shortModelName("haiku"), "haiku");
    assert.equal(shortModelName(""), "");
  });
});

describe("the state in words", () => {
  it("lights no chip when no call is on, and Idle while connecting", () => {
    assert.equal(currentChip("off"), undefined);
    assert.equal(currentChip("error"), undefined);
    assert.equal(currentChip("connecting"), "idle");
    assert.equal(currentChip("working"), "working");
  });

  it("carries the failure into the status line", () => {
    assert.equal(phaseSentence("error", "The microphone was refused."), "Voice failed · The microphone was refused.");
    assert.equal(phaseSentence("error"), "Voice failed");
    assert.equal(phaseSentence("off"), "Ready · hold Ctrl to talk");
  });

  it("counts connecting as a call that is on, and a failure as one that is not", () => {
    assert.equal(isCallOn("connecting"), true);
    assert.equal(isCallOn("speaking"), true);
    assert.equal(isCallOn("off"), false);
    assert.equal(isCallOn("error"), false);
  });
});

describe("Jev's decision", () => {
  it("names who decided, the kind of work and the model", () => {
    assert.equal(routeLine(route()), "Jev → Plan → claude-opus-5-5 · high");
  });

  it("says so when Jev was not the one deciding", () => {
    assert.equal(routeLine(route({ source: "heuristic", taskType: "normal", model: "haiku", effort: "low" })), "Keyword match → Normal request → haiku · low");
    assert.ok(!routeLine(route({ source: "override" })).startsWith("Jev"));
  });
});

describe("why a live call cannot start", () => {
  it("says nothing when it can", () => {
    assert.equal(callBlocker({ available: true, voice: { enabled: true, liveConfigured: true }, statusError: false }), undefined);
  });

  it("tells a missing key from voice being switched off", () => {
    assert.equal(callBlocker({ available: false, voice: { enabled: true, liveConfigured: false }, statusError: false }), "no-key");
    assert.equal(callBlocker({ available: false, voice: { enabled: false, liveConfigured: true }, statusError: false }), "switched-off");
    assert.equal(CALL_BLOCKER_TEXT["no-key"], "Add OPENAI_API_KEY to .env and restart AgentOS.");
  });

  it("names the key first when both are wrong, because the switch alone would not help", () => {
    assert.equal(callBlocker({ available: false, voice: { enabled: false, liveConfigured: false }, statusError: false }), "no-key");
  });

  it("does not guess while the status is loading or unreadable", () => {
    assert.equal(callBlocker({ available: false, statusError: false }), "checking");
    assert.equal(callBlocker({ available: false, statusError: true }), "status-unreadable");
  });
});

describe("small figures", () => {
  it("lights at least one segment for any spend, and never more than there are", () => {
    assert.equal(meterSegments(0, 20), 0);
    assert.equal(meterSegments(0.01, 20), 1);
    assert.equal(meterSegments(0.39, 20), 8);
    assert.equal(meterSegments(1.4, 20), 20);
    assert.equal(meterSegments(Number.NaN, 20), 0);
  });

  it("pads the clock", () => {
    assert.deepEqual(clockParts(new Date(2026, 11, 7, 9, 5, 3)), { hours: "09", minutes: "05", seconds: "03" });
  });
});
