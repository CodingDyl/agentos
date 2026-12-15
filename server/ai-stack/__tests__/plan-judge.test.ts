import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, describe, it, mock } from "node:test";
import type { JevRequestBody } from "../../mail/jev-client";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-plan-judge-"));
process.env.AGENTOS_UI_DIR = directory;

const { resetAiSettingsCache, setPlansOnly } = await import("../settings");
const { judgeOnPlan, judgePrompt, judgeRunners, judgeSchema, PlanJudgeError, readJudgement } = await import("../plan-judge");
const { JevError, sendToJev } = await import("../../mail/jev-client");
const { activeMailClassifier } = await import("../../mail/classifier");

const body: JevRequestBody = {
  model: "jev-latest",
  state: { email: { from: "a@b.c", subject: "Invoice 12", snippet: "Please pay" } },
  questions: {
    category: { type: "choice", instructions: "Which category?", criteria: { finance: "Money", spam: "Junk" } },
    needs_reply: { type: "noul", instructions: "Is a person waiting?", criteria: { true: "Yes", false: "No" } },
    urgency: { type: "score", instructions: "How soon?", criteria: ["Never", "This week", "Today"] },
  },
};
const good = '{"category":"finance","needs_reply":true,"urgency":3}';

const originalFetch = globalThis.fetch;
const originalRunners = { ...judgeRunners };

beforeEach(() => {
  fs.rmSync(path.join(directory, "ai-stack.json"), { force: true });
  resetAiSettingsCache();
  globalThis.fetch = mock.fn(() => {
    throw new Error("Jev must not be contacted in plans-only mode");
  }) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  Object.assign(judgeRunners, originalRunners);
  delete process.env.JEV_API_KEY;
});

after(() => fs.rmSync(directory, { recursive: true, force: true }));

describe("Jev's questions on a plan or local model", () => {
  it("constrains each question to its own kind of answer", () => {
    assert.deepEqual(judgeSchema(body.questions), {
      type: "object",
      properties: {
        category: { type: "string", enum: ["finance", "spam"] },
        needs_reply: { type: "boolean" },
        urgency: { type: "integer", minimum: 1, maximum: 3 },
      },
      required: ["category", "needs_reply", "urgency"],
      additionalProperties: false,
    });
  });

  it("puts the state and every option in the prompt", () => {
    const prompt = judgePrompt(body);
    assert.match(prompt, /Invoice 12/);
    assert.match(prompt, /"finance": Money/);
    assert.match(prompt, /3: Today/);
  });

  it("reads a reply into Jev's answer shape, code fence or not", () => {
    const { answers } = readJudgement(body, `\`\`\`json\n${good}\n\`\`\``);
    assert.deepEqual(answers.category, { type: "choice", choice: "finance", probabilities: { finance: 1 }, confidence: 1 });
    assert.deepEqual(answers.needs_reply, { type: "noul", noul: 1 });
    assert.equal(answers.urgency.type === "score" && answers.urgency.score, 3);
  });

  it("refuses a choice that was never offered, a score out of range, and prose", () => {
    assert.throws(() => readJudgement(body, '{"category":"client","needs_reply":true,"urgency":3}'), PlanJudgeError);
    assert.throws(() => readJudgement(body, '{"category":"spam","needs_reply":false,"urgency":4}'), PlanJudgeError);
    assert.throws(() => readJudgement(body, '{"category":"spam","needs_reply":"no","urgency":1}'), PlanJudgeError);
    assert.throws(() => readJudgement(body, "I think it is finance."), PlanJudgeError);
  });

  it("asks the local model first, and a plan only when that fails", async () => {
    const asked: string[] = [];
    judgeRunners.local = async () => {
      asked.push("local");
      return "not json";
    };
    judgeRunners.plan = async () => {
      asked.push("plan");
      return good;
    };

    const result = await judgeOnPlan(body);
    assert.deepEqual(asked, ["local", "plan"]);
    assert.equal(result.answers.category.type === "choice" && result.answers.category.choice, "finance");
  });

  it("says what failed when nothing can answer", async () => {
    judgeRunners.local = async () => {
      throw new Error("Ollama is not running");
    };
    judgeRunners.plan = async () => "still not json";
    await assert.rejects(judgeOnPlan(body), /Local model: Ollama is not running\. Plan: The answer was not JSON\./);
  });
});

describe("mail triage in plans-only mode", () => {
  it("answers a Jev request without contacting Jev, and without a Jev key", async () => {
    setPlansOnly(true);
    judgeRunners.local = async () => good;
    const response = await sendToJev(body);
    assert.equal(response.answers.needs_reply.type === "noul" && response.answers.needs_reply.noul, 1);
  });

  it("reports a failure as a Jev failure, so mail sync counts it and carries on", async () => {
    setPlansOnly(true);
    judgeRunners.local = async () => "nope";
    judgeRunners.plan = async () => "nope";
    await assert.rejects(sendToJev(body), (error: unknown) => error instanceof JevError && error.reason === "failed");
  });

  it("keeps the inbox sorted", () => {
    assert.equal(activeMailClassifier(), "manual", "no Jev key and plans-only off");
    setPlansOnly(true);
    assert.equal(activeMailClassifier(), "jev");
  });
});
