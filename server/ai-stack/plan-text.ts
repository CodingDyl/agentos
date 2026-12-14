import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { withoutComposioKey } from "../composio/key";
import { findOnPath } from "./detect";
import { isAiEnabled } from "./settings";

/**
 * One prompt in, one answer out, on a plan the owner already pays for.
 *
 * In plans-only mode this stands in for Hermes' text tasks (reviews, drafts):
 * Hermes bills per use through its model provider, and a review once failed
 * on empty credits while two subscriptions sat unused. Claude Code is asked
 * first, then Codex. Neither gets tools or a repository: the caller has put
 * everything the answer needs in the prompt.
 */

export interface PlanTextOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type PlanTextRunner = (prompt: string, options: PlanTextOptions) => Promise<string>;

export class PlanTextError extends Error {
  constructor(
    message: string,
    readonly reason: "not-configured" | "failed",
  ) {
    super(message);
    this.name = "PlanTextError";
  }
}

const NAMES = { "claude-code": "Claude Code", codex: "Codex" } as const;
type PlanAi = keyof typeof NAMES;
const ORDER: readonly PlanAi[] = ["claude-code", "codex"];

async function runClaude(prompt: string, options: PlanTextOptions): Promise<string> {
  // Imported late: claude-print pulls in the motion studio, which itself calls Hermes.
  const { runClaudePrint } = await import("../video-ideas/claude-print");
  return runClaudePrint(prompt, options);
}

/** `codex exec`, read-only, on the ChatGPT login (API keys are stripped so it never bills per token). */
async function runCodex(prompt: string, options: PlanTextOptions): Promise<string> {
  const binary = await findOnPath("codex");
  if (!binary) throw new Error("Codex (`codex`) is not installed.");

  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-codex-text-"));
  const lastMessage = path.join(directory, "answer.txt");
  const env: NodeJS.ProcessEnv = withoutComposioKey(process.env);
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        binary,
        [
          "exec",
          "--sandbox",
          "read-only",
          "--skip-git-repo-check",
          "--output-last-message",
          lastMessage,
          "-c",
          "check_for_update_on_startup=false",
          "-c",
          'approval_policy="never"',
          "-",
        ],
        { cwd: directory, env, stdio: ["pipe", "ignore", "pipe"] },
      );
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-2000);
      });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, options.timeoutMs ?? 5 * 60 * 1000);
      const abort = () => child.kill("SIGKILL");
      options.signal?.addEventListener("abort", abort, { once: true });
      const done = (error?: Error) => {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      };
      child.on("error", done);
      child.on("close", (code) => {
        if (code === 0) done();
        else done(new Error(timedOut ? "Codex took too long to answer." : `Codex did not answer: ${stderr.trim().split("\n").pop() || `exit ${code}`}`));
      });
      child.stdin.end(prompt);
    });

    const answer = (await fs.readFile(lastMessage, "utf8").catch(() => "")).trim();
    if (!answer) throw new Error("Codex returned an empty answer.");
    return answer;
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

/** Replaceable so tests never start a real CLI. */
export const planTextRunners: Record<PlanAi, PlanTextRunner> = {
  "claude-code": runClaude,
  codex: runCodex,
};

/** Asks each switched-on plan in turn; the first answer wins. */
export async function answerOnPlan(prompt: string, options: PlanTextOptions = {}): Promise<string> {
  const available = ORDER.filter((id) => isAiEnabled(id));
  if (available.length === 0) {
    throw new PlanTextError(
      "AgentOS is set to use only your plans, but neither Claude Code or Codex is switched on. Switch one on in Operations → AI Stack.",
      "not-configured",
    );
  }

  const failures: string[] = [];
  for (const id of available) {
    try {
      const answer = (await planTextRunners[id](prompt, options)).trim();
      if (answer) return answer;
      failures.push(`${NAMES[id]}: empty answer`);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      failures.push(`${NAMES[id]}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  throw new PlanTextError(`None of your plans could answer. ${failures.join(". ")}.`, "failed");
}
