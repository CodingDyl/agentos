import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-plans-only-"));
process.env.AGENTOS_UI_DIR = directory;

const { isAiEnabled, isPlansOnly, resetAiSettingsCache, setAiEnabled, setPlansOnly } = await import("../settings");
const { planTextRunners } = await import("../plan-text");
const { HermesError, sendToHermes } = await import("../../hermes/client");
const { createLiveSession } = await import("../../voice/live");

const originalFetch = globalThis.fetch;
const originalRunners = { ...planTextRunners };

beforeEach(() => {
  fs.rmSync(path.join(directory, "ai-stack.json"), { force: true });
  resetAiSettingsCache();
  process.env.HERMES_API_KEY = "k";
  process.env.OPENAI_API_KEY = "k";
  globalThis.fetch = mock.fn(() => {
    throw new Error("no paid service may be contacted in plans-only mode");
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  Object.assign(planTextRunners, originalRunners);
  delete process.env.HERMES_API_KEY;
  delete process.env.OPENAI_API_KEY;
});

after(() => fs.rmSync(directory, { recursive: true, force: true }));

/**
 * The owner pays for Claude, GPT and Grok plans and runs local models. With
 * plans-only on, nothing that bills per use may be called: on 2026-12-14 a
 * review went to OpenRouter through Hermes and failed on empty credits.
 */
describe("plans-only mode", () => {
  it("is off until switched on, and persists", () => {
    assert.equal(isPlansOnly(), false);
    setPlansOnly(true);
    resetAiSettingsCache();
    assert.equal(isPlansOnly(), true);
  });

  it("switches off every AI that is not a plan or a local model", () => {
    setAiEnabled("claude-code", true);
    setAiEnabled("codex", true);
    setAiEnabled("gemini", true);
    setPlansOnly(true);

    for (const id of ["hermes", "hermes-worker", "jev", "claude", "grok", "gemini"]) {
      assert.equal(isAiEnabled(id), false, id);
    }
    assert.equal(isAiEnabled("claude-code"), true);
    assert.equal(isAiEnabled("codex"), true);
    assert.equal(isAiEnabled("ollama"), true);
    assert.equal(isAiEnabled("grok-bot"), false, "a plan AI still has its own switch");
  });

  it("gives the other AIs back when switched off again", () => {
    setPlansOnly(true);
    setPlansOnly(false);
    assert.equal(isAiEnabled("hermes"), true);
  });

  it("answers a Hermes text task with Claude Code, without contacting Hermes", async () => {
    setAiEnabled("claude-code", true);
    setPlansOnly(true);
    const seen: string[] = [];
    planTextRunners["claude-code"] = async (prompt) => {
      seen.push(prompt);
      return '{"verdict":"pass"}';
    };

    const reply = await sendToHermes("the packet", { operation: "code-review", system: "Return JSON." });

    assert.equal(reply, '{"verdict":"pass"}');
    assert.match(seen[0], /Return JSON\./);
    assert.match(seen[0], /the packet/);
  });

  it("falls back to Codex when Claude Code cannot answer", async () => {
    setAiEnabled("claude-code", true);
    setAiEnabled("codex", true);
    setPlansOnly(true);
    planTextRunners["claude-code"] = async () => {
      throw new Error("usage limit reached");
    };
    planTextRunners.codex = async () => "from codex";

    assert.equal(await sendToHermes("ping"), "from codex");
  });

  it("says what failed when no plan can answer", async () => {
    setAiEnabled("claude-code", true);
    setPlansOnly(true);
    planTextRunners["claude-code"] = async () => {
      throw new Error("usage limit reached");
    };

    await assert.rejects(
      sendToHermes("ping"),
      (error: unknown) => error instanceof HermesError && error.reason === "failed" && /Claude Code: usage limit reached/.test(error.message),
    );
  });

  it("says to switch a plan on when none is", async () => {
    setPlansOnly(true);
    await assert.rejects(
      sendToHermes("ping"),
      (error: unknown) => error instanceof HermesError && error.reason === "not-configured" && /Claude Code or Codex/.test(error.message),
    );
  });

  it("does not start a pay-per-use live voice call", async () => {
    setPlansOnly(true);
    await assert.rejects(createLiveSession("v=0"), /plans/i);
  });
});
