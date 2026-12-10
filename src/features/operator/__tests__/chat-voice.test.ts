import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChatApprovalPart, ChatMessage } from "@shared/chat-types";
import { approvalPrompt, busyPrompt, confirmPrompt, parseChatVoiceCommand, pendingApproval, spokenSummary } from "../chat-voice";

const kind = (text: string) => parseChatVoiceCommand(text)?.kind;

describe("what a spoken sentence means in a chat", () => {
  it("short commands, with or without the wake word", () => {
    assert.equal(kind("Stop."), "stop");
    assert.equal(kind("Jarvis, stop it"), "stop");
    assert.equal(kind("allow"), "allow");
    assert.equal(kind("Go ahead"), "allow");
    assert.equal(kind("Confirm."), "confirm");
    assert.equal(kind("New chat"), "new-chat");
    assert.equal(kind("clear the chat"), "new-chat");
  });

  it("saying no, in the ways people say it", () => {
    for (const phrase of ["don't allow", "Don't allow it", "do not run that", "deny", "no", "nope", "reject"]) {
      assert.equal(kind(phrase), "deny", phrase);
    }
  });

  it("a sentence that only starts like a command is a message", () => {
    assert.deepEqual(parseChatVoiceCommand("stop the build failing on CI"), { kind: "message", text: "stop the build failing on CI" });
    assert.deepEqual(parseChatVoiceCommand("Hey Jarvis, allow me to explain the bug"), { kind: "message", text: "allow me to explain the bug" });
    assert.equal(parseChatVoiceCommand("  "), undefined);
  });
});

const approval: ChatApprovalPart = { type: "approval", id: "a1", tool: "Bash", summary: "git push origin main", reason: "Runs git, which isn't on the read-only list.", status: "pending" };

describe("what Jarvis says", () => {
  it("names the action and the reason, then asks", () => {
    assert.equal(approvalPrompt("Codex", approval), "Codex wants to run git push origin main. Runs git, which isn't on the read-only list. Say allow, or don't allow.");
  });

  it("reads back exactly what will run before 'confirm' lets it", () => {
    assert.equal(confirmPrompt(approval), "It will run git push origin main. Say confirm to go ahead.");
    assert.equal(confirmPrompt({ ...approval, tool: "Edit", summary: "/etc/hosts" }), "It will edit /etc/hosts. Say confirm to go ahead.");
    assert.equal(
      confirmPrompt({ ...approval, tool: "mcp__agentos__send_email", summary: 'email to sam@example.com, subject "Quote"' }),
      'It will send email to sam@example.com, subject "Quote". Say confirm to go ahead.',
    );
  });

  it("finds the approval waiting in a reply", () => {
    const message: ChatMessage = { id: "m", role: "assistant", createdAt: "", parts: [{ type: "text", text: "Hi" }, approval] };
    assert.equal(pendingApproval(message)?.id, "a1");
    assert.equal(pendingApproval({ ...message, parts: [{ ...approval, status: "allowed" }] }), undefined);
  });

  it("speaks the first sentences of a reply, without code or markdown", () => {
    const message: ChatMessage = {
      id: "m",
      role: "assistant",
      createdAt: "",
      parts: [{ type: "text", text: "## Fixed\nThe **lint** errors were in `animate.test.ts`. I typed them properly.\n```ts\nconst x = 1;\n```\nThird sentence here." }],
    };
    assert.equal(spokenSummary(message), "Fixed The lint errors were in animate.test.ts. I typed them properly.");
    assert.equal(spokenSummary({ ...message, error: "Stopped." }), "Stopped.");
    assert.equal(spokenSummary({ ...message, parts: [] }), undefined);
  });
});

describe("what Jarvis says when a request arrives while the chat is busy", () => {
  const approval: ChatApprovalPart = { type: "approval", id: "approval_1", tool: "Bash", summary: "git push origin main", reason: "Runs git, which isn't on the read-only list.", status: "pending" };

  it("repeats the question when the chat waits for an answer", () => {
    assert.equal(
      busyPrompt("Claude", approval),
      "I still need your answer first. Claude wants to run git push origin main. Runs git, which isn't on the read-only list. Say allow, or don't allow.",
    );
  });

  it("says it is still working when nothing waits for an answer", () => {
    assert.equal(busyPrompt("Claude", undefined), "I'm still working on your last request. Say stop to cancel it, or wait for it.");
  });
});

describe("a longer summary for a voice that puts it in its own words", () => {
  it("keeps more sentences when asked", () => {
    const message: ChatMessage = {
      id: "m1",
      role: "assistant",
      createdAt: "2026-12-10T10:00:00.000Z",
      parts: [{ type: "text", text: "Your calendar is empty. Three emails need you. Sam asked about the quote. SARS wrote on the 2nd." }],
    };
    assert.equal(spokenSummary(message), "Your calendar is empty. Three emails need you.");
    assert.equal(spokenSummary(message, 12), "Your calendar is empty. Three emails need you. Sam asked about the quote. SARS wrote on the 2nd.");
  });
});
