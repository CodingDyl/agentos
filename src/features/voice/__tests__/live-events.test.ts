import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clipCommentary, closeEvent, commentaryEvent, COMMENTARY_MAX_CHARS, parseLiveEvent, thinkingEvent } from "../live-events";

const parse = (value: unknown) => parseLiveEvent(JSON.stringify(value));

describe("parseLiveEvent", () => {
  it("reads the session starting", () => {
    assert.deepEqual(parse({ type: "session.started", session: { id: "sess_1" } }), { type: "started" });
  });

  it("reads what you said and what GPT-Live said", () => {
    assert.deepEqual(parse({ type: "session.input_transcript.delta", delta: "what is ", start_ms: 0, end_ms: 400 }), { type: "heard", delta: "what is " });
    assert.deepEqual(parse({ type: "session.output_transcript.delta", delta: "One moment.", start_ms: 900, end_ms: 1500 }), { type: "said", delta: "One moment." });
  });

  it("reads a delegation, which carries an id and no task", () => {
    assert.deepEqual(parse({ type: "session.delegation.created", delegation: { id: "del_1", target: "client" }, offset_ms: 1200 }), { type: "delegation", id: "del_1" });
    assert.deepEqual(parse({ type: "session.delegation.created", delegation_id: "del_2" }), { type: "delegation", id: "del_2" });
  });

  it("reads the call closing, with or without a reason", () => {
    assert.deepEqual(parse({ type: "session.closed", reason: "client_closed" }), { type: "closed", reason: "client_closed" });
    assert.deepEqual(parse({ type: "session.closed" }), { type: "closed", reason: "" });
    assert.deepEqual(parse({ type: "session.closed", reason: 7 }), { type: "closed", reason: "" });
  });

  it("reads an error, falling back to its code and then a plain line", () => {
    assert.deepEqual(parse({ type: "error", error: { type: "invalid_request_error", code: "bad_event", message: "Unknown event." } }), { type: "error", message: "Unknown event." });
    assert.deepEqual(parse({ type: "error", error: { code: "rate_limited" } }), { type: "error", message: "rate_limited" });
    assert.deepEqual(parse({ type: "error" }), { type: "error", message: "GPT-Live reported an error." });
    assert.deepEqual(parse({ type: "error", error: "boom" }), { type: "error", message: "GPT-Live reported an error." });
  });

  it("ignores events it has no use for", () => {
    assert.equal(parse({ type: "session.usage.updated", usage: { total_tokens: 12 } }), undefined);
    assert.equal(parse({ type: "session.output_audio.delta", delta: "AAAA" }), undefined);
    assert.equal(parse({ type: "something.new" }), undefined);
  });

  it("ignores events missing what they are for", () => {
    assert.equal(parse({ type: "session.input_transcript.delta" }), undefined);
    assert.equal(parse({ type: "session.output_transcript.delta", delta: "" }), undefined);
    assert.equal(parse({ type: "session.input_transcript.delta", delta: 4 }), undefined);
    assert.equal(parse({ type: "session.delegation.created", delegation: { target: "client" } }), undefined);
    assert.equal(parse({ type: "session.delegation.created", delegation: "del_1" }), undefined);
  });

  it("ignores anything that is not an event object", () => {
    for (const raw of ["", "not json", "{", "null", "42", '"session.started"', "[]", "{}", '{"type":7}']) {
      assert.equal(parseLiveEvent(raw), undefined, raw);
    }
  });
});

describe("clipCommentary", () => {
  it("leaves a short answer alone, trimmed", () => {
    assert.equal(clipCommentary("  Three tasks are due today.  "), "Three tasks are due today.");
  });

  it("cuts a long answer at the last sentence that fits", () => {
    const sentence = "This sentence is exactly forty characters. ";
    const clipped = clipCommentary(sentence.repeat(100));
    assert.ok(clipped.length <= COMMENTARY_MAX_CHARS);
    assert.ok(clipped.length > COMMENTARY_MAX_CHARS - sentence.length);
    assert.ok(clipped.endsWith("characters."));
  });

  it("cuts at a word when there is no sentence end", () => {
    assert.equal(clipCommentary("alpha beta gamma delta", 12), "alpha beta");
  });

  it("does not treat a dot inside a file name as a sentence end", () => {
    assert.equal(clipCommentary("see animate.test.ts for more words here", 22), "see animate.test.ts");
  });

  it("cuts hard when there is nowhere better", () => {
    assert.equal(clipCommentary("x".repeat(50), 10), "x".repeat(10));
  });
});

describe("events sent to GPT-Live", () => {
  it("builds commentary for a delegation, clipped", () => {
    const event = commentaryEvent("del_1", "x".repeat(5000));
    assert.equal(event.type, "session.commentary.append");
    assert.equal(event.delegation_id, "del_1");
    assert.equal(event.content.length, COMMENTARY_MAX_CHARS);
    assert.match(event.event_id, /^evt_.+/);
  });

  it("builds quiet progress with empty content", () => {
    const event = thinkingEvent("del_1");
    assert.deepEqual({ ...event, event_id: "" }, { type: "session.thinking.append", event_id: "", delegation_id: "del_1", content: "" });
  });

  it("builds a close", () => {
    assert.equal(closeEvent().type, "session.close");
  });

  it("gives every event its own id", () => {
    const ids = new Set([commentaryEvent("d", "a").event_id, commentaryEvent("d", "a").event_id, thinkingEvent("d").event_id, closeEvent().event_id]);
    assert.equal(ids.size, 4);
  });
});
