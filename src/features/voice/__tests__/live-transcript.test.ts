import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LiveTranscript } from "../live-transcript";

describe("LiveTranscript", () => {
  it("has nothing to hand over before anything is said", () => {
    const transcript = new LiveTranscript();
    assert.equal(transcript.takeRequest(), "");
    assert.equal(transcript.heard(), "");
    assert.equal(transcript.said(), "");
  });

  it("joins pieces into the request, with whitespace tidied", () => {
    const transcript = new LiveTranscript();
    for (const delta of ["  What's", " on  my", "\nlist ", "today? "]) transcript.addHeard(delta);
    assert.equal(transcript.takeRequest(), "What's on my list today?");
  });

  it("hands over only what was said since the last request", () => {
    const transcript = new LiveTranscript();
    transcript.addHeard("What's due today?");
    assert.equal(transcript.takeRequest(), "What's due today?");
    assert.equal(transcript.takeRequest(), "");

    transcript.addSaid("Let me check.");
    transcript.addHeard("And tomorrow?");
    assert.equal(transcript.takeRequest(), "And tomorrow?");
  });

  it("keeps everything you said across GPT-Live's replies until it is taken", () => {
    const transcript = new LiveTranscript();
    transcript.addHeard("Email Sam");
    transcript.addSaid("About what?");
    transcript.addHeard(" about the invoice.");
    assert.equal(transcript.takeRequest(), "Email Sam about the invoice.");
  });

  it("treats whitespace alone as nothing said", () => {
    const transcript = new LiveTranscript();
    transcript.addHeard("  \n ");
    assert.equal(transcript.takeRequest(), "");
  });

  it("shows the latest utterance from each side", () => {
    const transcript = new LiveTranscript();
    transcript.addHeard("Hello ");
    transcript.addHeard("there.");
    assert.equal(transcript.heard(), "Hello there.");

    transcript.addSaid("Good ");
    transcript.addSaid("morning.");
    assert.equal(transcript.said(), "Good morning.");
    // Your last words stay up while GPT-Live answers.
    assert.equal(transcript.heard(), "Hello there.");

    transcript.addHeard("What's next?");
    assert.equal(transcript.heard(), "What's next?");
    assert.equal(transcript.said(), "Good morning.");

    transcript.addSaid("Two things.");
    assert.equal(transcript.said(), "Two things.");
  });

  it("starts a new utterance each time the other side resumes", () => {
    const transcript = new LiveTranscript();
    transcript.addSaid("One.");
    transcript.addHeard("a");
    transcript.addSaid("Two.");
    transcript.addHeard("b");
    assert.equal(transcript.said(), "Two.");
    assert.equal(transcript.heard(), "b");
    assert.equal(transcript.takeRequest(), "ab");
  });
});
