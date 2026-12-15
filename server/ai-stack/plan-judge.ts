import type { JevAnswer, JevRequestBody, JevResponseBody } from "../mail/jev-client";
import { ollamaChat } from "../workers/providers/ollama-client";
import { answerOnPlan } from "./plan-text";
import { isAiEnabled, ollamaSettings } from "./settings";

/**
 * Jev's questions, answered without Jev.
 *
 * Jev bills per use, so in plans-only mode the same request (some state, and
 * a set of choice / yes-no / score questions about it) goes to a local Ollama
 * model first, then to a plan (Claude Code, then Codex). The reply has Jev's
 * shape, so every caller reads it exactly as before.
 *
 * What is lost: Jev returns real probabilities. A model that answers in JSON
 * gives one answer per question, so a yes is 1 and a no is 0.
 */

export class PlanJudgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanJudgeError";
  }
}

type Question = JevRequestBody["questions"][string];

/** What a valid answer to each question looks like, as JSON Schema. */
export function judgeSchema(questions: JevRequestBody["questions"]): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [key, question] of Object.entries(questions)) {
    if (question.type === "choice") properties[key] = { type: "string", enum: Object.keys(question.criteria) };
    else if (question.type === "noul") properties[key] = { type: "boolean" };
    else properties[key] = { type: "integer", minimum: 1, maximum: question.criteria.length };
  }
  return { type: "object", properties, required: Object.keys(questions), additionalProperties: false };
}

const text = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

function describe(key: string, question: Question): string {
  const lines = [`"${key}": ${text(question.instructions)}`];
  if (question.type === "choice") {
    lines.push("  Answer with exactly one of these strings:");
    for (const [option, meaning] of Object.entries(question.criteria)) lines.push(`  - "${option}": ${text(meaning)}`);
  } else if (question.type === "noul") {
    lines.push("  Answer true or false:");
    for (const [option, meaning] of Object.entries(question.criteria)) lines.push(`  - ${option}: ${text(meaning)}`);
  } else {
    lines.push(`  Answer with one whole number from 1 to ${question.criteria.length}:`);
    question.criteria.forEach((meaning, index) => lines.push(`  - ${index + 1}: ${text(meaning)}`));
  }
  return lines.join("\n");
}

export function judgePrompt(body: JevRequestBody): string {
  return [
    "You are a careful classifier. Read STATE, then answer every question about it.",
    "Reply with one JSON object only: one key per question, no other keys, no prose, no code fence.",
    "",
    "STATE:",
    JSON.stringify(body.state, null, 2),
    "",
    "QUESTIONS:",
    ...Object.entries(body.questions).map(([key, question]) => describe(key, question)),
  ].join("\n");
}

/** Reads a model's JSON reply into Jev's answer shape, or says exactly what was wrong with it. */
export function readJudgement(body: JevRequestBody, reply: string): JevResponseBody {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(reply.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new PlanJudgeError("The answer was not JSON.");
  }

  const answers: Record<string, JevAnswer> = {};
  for (const [key, question] of Object.entries(body.questions)) {
    const value = parsed[key];
    if (question.type === "choice") {
      if (typeof value !== "string" || !Object.prototype.hasOwnProperty.call(question.criteria, value)) {
        throw new PlanJudgeError(`"${key}" was not one of the allowed choices.`);
      }
      answers[key] = { type: "choice", choice: value, probabilities: { [value]: 1 }, confidence: 1 };
    } else if (question.type === "noul") {
      if (typeof value !== "boolean") throw new PlanJudgeError(`"${key}" was not true or false.`);
      answers[key] = { type: "noul", noul: value ? 1 : 0 };
    } else {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > question.criteria.length) {
        throw new PlanJudgeError(`"${key}" was not a whole number from 1 to ${question.criteria.length}.`);
      }
      answers[key] = { type: "score", score: value, legend: {}, probabilities: { [String(value)]: 1 }, confidence: 1 };
    }
  }

  return { model: "plan-judge", answers };
}

export type JudgeRunner = (prompt: string, schema: Record<string, unknown>) => Promise<string>;

/** The first enabled Ollama model the operator marked for classification. */
function localModel(): { baseUrl: string; model: string; timeoutMs: number } | undefined {
  const settings = ollamaSettings();
  if (!settings || !isAiEnabled("ollama")) return undefined;
  const found = Object.entries(settings.models).find(([, config]) => config.enabled && config.categories.includes("classification"));
  return found ? { baseUrl: settings.baseUrl, model: found[0], timeoutMs: found[1].timeoutMs } : undefined;
}

async function runLocal(prompt: string, schema: Record<string, unknown>): Promise<string> {
  const local = localModel();
  if (!local) throw new Error("no local model is switched on for classification");
  const reply = await ollamaChat(
    local.baseUrl,
    {
      model: local.model,
      messages: [{ role: "user", content: prompt }],
      // The schema constrains the reply, so a small model cannot wander off it.
      format: schema,
      options: { num_predict: 400, num_ctx: 8192, temperature: 0 },
    },
    local.timeoutMs,
  );
  return reply.content;
}

/** Replaceable so tests never contact Ollama or start a CLI. */
export const judgeRunners: { local: JudgeRunner; plan: JudgeRunner } = {
  local: runLocal,
  plan: (prompt) => answerOnPlan(prompt, { timeoutMs: 120_000 }),
};

export async function judgeOnPlan(body: JevRequestBody): Promise<JevResponseBody> {
  const prompt = judgePrompt(body);
  const schema = judgeSchema(body.questions);
  const failures: string[] = [];

  for (const [name, run] of [["Local model", judgeRunners.local], ["Plan", judgeRunners.plan]] as const) {
    try {
      return readJudgement(body, await run(prompt, schema));
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new PlanJudgeError(`Neither a local model nor a plan could answer. ${failures.join(". ")}`);
}
