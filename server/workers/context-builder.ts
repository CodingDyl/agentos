import fs from "node:fs/promises";
import path from "node:path";
import { agentOSRoot } from "../agentos/filesystem";
import type { WorkerJob } from "../../shared/worker-types";
import { WORKER_TOOLING_RULE } from "./verifiable";
import { MEMORY_CONFLICT_RULE } from "../../shared/memory-ownership";

/**
 * The handoff contract.
 *
 * A worker is given an objective, the few files that bear on it, bounded
 * excerpts from the vault chosen for this task (with their sources), what it
 * may not do, and how the work will be judged — and nothing else. It never
 * receives the whole vault, the portfolio, or anything about work it was not
 * asked to do.
 *
 * Scope is the safety property here: a worker that cannot see the rest of the
 * system cannot wander into it. This builder is the one place that decides what
 * crosses that line.
 */

/** Constraints every coding job carries, whatever else it was given. */
const STANDING_CONSTRAINTS: readonly string[] = [
  "Work only inside the worktree you were given.",
  "Do not modify AgentOS vault files.",
  "Do not commit, push, or change git remotes.",
  "Do not run git fetch, pull, merge, or rebase. AgentOS keeps the checkout current and commits after review.",
  "Do not make architectural changes beyond the objective.",
  WORKER_TOOLING_RULE,
];

/**
 * How a worker hands back a document worth keeping.
 *
 * Not every reply is a document: a progress note or a closing summary is not.
 * A plan, a research write-up, a report or a proposal is, and it is kept by
 * naming it — one line per file, in a fixed shape AgentOS can read without a
 * model — so nothing has to guess what mattered.
 */
const ARTIFACT_INSTRUCTIONS = [
  "If you produce a document worth keeping (a plan, research, a report, a",
  "specification, an architecture proposal), write it as Markdown inside an",
  "`artifacts/` folder in the worktree, and end your closing summary with one",
  "line per document, exactly in this form:",
  "Artifact: artifacts/<file>.md - <Title> (<plan|research|spec|design|review|report|notes>)",
  "Do not create documents for ordinary progress updates.",
].join("\n");

/**
 * How a worker proposes memory. Proposals only: a person reviews each one at
 * closeout, and nothing is saved unless they keep it. The fixed line shape is
 * read without a model, like the artifact lines above.
 */
const MEMORY_INSTRUCTIONS = [
  "If this work established something worth remembering beyond this task, you",
  "may propose it at the end of your closing summary, one line each (at most a",
  "few), exactly in this form:",
  "Remember: <pattern|lesson|decision|constraint|business-rule|fact> | <Title> | <one or two sentences>",
  "Propose only reusable patterns, lessons learned, durable decisions,",
  "constraints, business rules or important project facts. Never routine",
  "implementation details or temporary debugging findings.",
  "If the project's current status should change, add one line:",
  "Status update: <where the project now stands and what is next>",
  MEMORY_CONFLICT_RULE,
].join("\n");

function section(heading: string, body: string | undefined): string | undefined {
  return body && body.trim().length > 0 ? `${heading}\n${body.trim()}` : undefined;
}

function list(items: readonly string[] | undefined): string | undefined {
  const entries = (items ?? []).filter((item) => item.trim().length > 0);
  if (entries.length === 0) return undefined;

  return entries.map((item) => `- ${item.trim()}`).join("\n");
}

/**
 * The vault's part of the brief — or, when there is none, why not.
 *
 * Silence would read as "the vault had nothing to say", which is a different
 * fact from "the vault was unplugged" and must not be confused with it.
 */
function memorySection(job: WorkerJob): string | undefined {
  const memory = job.memoryContext;
  if (!memory) return undefined;

  const notes = memory.warnings.map((warning) => `Note: ${warning}`).join("\n");
  if (memory.status === "unavailable" || !memory.text) {
    return notes || "Vault memory was not available for this job.";
  }
  return notes ? `${memory.text}\n\n${notes}` : memory.text;
}

/**
 * Builds one job's context packet.
 *
 * Plain text on purpose: every worker can read it, and an operator can read it
 * too — which matters, because this is the exact brief a worker was given when
 * the time comes to judge what it did.
 */
/** For a text task the final reply is the deliverable itself, not a report on it. */
function textTaskInstructions(job: WorkerJob): string {
  const json = job.expectedOutput?.format === "json";
  return [
    "This is a text task with no repository. Your final message must be the deliverable itself, and nothing else.",
    json ? "It must be valid JSON." : undefined,
    json && job.expectedOutput?.schema
      ? `It must conform to this JSON Schema:\n${JSON.stringify(job.expectedOutput.schema)}`
      : undefined,
  ]
    .filter((line): line is string => line !== undefined)
    .join("\n");
}

/** A skill's instructions, framed so the constraints above still win. */
function skillSection(instructions: string, baseDir?: string): string {
  return [
    "Follow these instructions for this kind of task. The person you are working for wrote them.",
    "Where they conflict with the constraints above, the constraints win.",
    // Multi-file skills name their own files relative to their folder.
    ...(baseDir ? [`The skill's files are in ${baseDir}; paths in these instructions are relative to it.`] : []),
    "",
    instructions.trim(),
  ].join("\n");
}

const TASTE_HEADING =
  "These are the owner's chosen inspiration for this workspace. Before any design or UI work, open every one and say what you are taking from each. They are inspiration for quality and feel, not pixels to copy. Ignore them for work with no UI.";

function tasteSection(job: WorkerJob): string | undefined {
  const references = job.tasteReferences ?? [];
  if (references.length === 0) return undefined;

  return [
    TASTE_HEADING,
    ...references.map((reference, index) =>
      [
        `${index + 1}. ${reference.path} (${reference.filename})`,
        reference.notes ? `   Why: ${reference.notes.trim()}` : undefined,
        reference.tags.length > 0 ? `   Tags: ${reference.tags.join(", ")}` : undefined,
        reference.sourceUrl ? `   Source: ${reference.sourceUrl}` : undefined,
        reference.snippet ? `   Snippet:\n${reference.snippet.trim()}` : undefined,
      ]
        .filter((line): line is string => line !== undefined)
        .join("\n"),
    ),
  ].join("\n");
}

export function buildContextPacket(job: WorkerJob): string {
  const constraints = [...(job.constraints ?? []), ...STANDING_CONSTRAINTS];

  return [
    "JOB",
    section("\nProject:", job.project),
    section("\nObjective:", job.objective),
    job.reportOnly
      ? section("\nReport only:", "Your final reply is the deliverable. Read and report. Do not create, edit or delete any file: a job that changes files fails.")
      : undefined,
    section("\nDesired outcome:", job.desiredOutcome),
    section("\nScope:", job.scope),
    section("\nProject start:", job.projectBrief),
    section("\nReference links:", list(job.referenceLinks)),
    section("\nTaste references:", tasteSection(job)),
    // Inline material for text tasks. Without it, a fallback worker would be
    // handed the objective ("summarise these notes") but not the notes.
    section("\nSupplied material:", job.inputText?.trim()),
    job.inputText || job.expectedOutput ? section("\nOutput:", textTaskInstructions(job)) : undefined,
    section("\nRelevant context:", list(job.contextFiles)),
    section("\nVault memory:", memorySection(job)),
    section("\nConstraints:", list(constraints)),
    section("\nAcceptance:", list(job.acceptanceCriteria)),
    job.skill ? section(`\nSkill: ${job.skill.name} (v${job.skill.version})`, skillSection(job.skill.instructions, job.skill.baseDir)) : undefined,
    job.targetBranch && job.baseCommit
      ? section(
          "\nBranch:",
          `Started from ${job.targetBranch} at ${job.baseCommit.slice(0, 8)}. AgentOS fast-forwards this checkout onto later work on ${job.targetBranch}; do not git fetch, pull or merge yourself. git log ${job.targetBranch} still shows what landed.`,
        )
      : undefined,
    section("\nValidation:", (job.validationCommands ?? []).join("\n")),
    section("\nDocuments:", ARTIFACT_INSTRUCTIONS),
    section("\nMemory:", MEMORY_INSTRUCTIONS),
  ]
    .filter((part): part is string => part !== undefined)
    .join("\n");
}

/**
 * Whether a request is complete enough to hand over.
 *
 * A job with no objective is not a job. A coding job aimed at nowhere is worse
 * than one that is refused, so both are caught before a worker is started
 * rather than surfacing as a confusing failure mid-run.
 */
const VISION_FILE = /\.(png|jpe?g|gif|webp|pdf|svg)$/i;

/** Reference files a vision-capable worker can open as images. */
export function visionAttachments(files: readonly string[] | undefined): string[] {
  return (files ?? []).filter((file) => VISION_FILE.test(file));
}

export function validateJobRequest(job: {
  objective?: unknown;
  project?: unknown;
  repoPath?: unknown;
}): string | undefined {
  if (typeof job.objective !== "string" || job.objective.trim().length === 0) {
    return "A job needs an objective.";
  }

  if (typeof job.project !== "string" || job.project.trim().length === 0) {
    return "A job needs a project.";
  }

  if (job.repoPath !== undefined && typeof job.repoPath !== "string") {
    return "The repository path must be a path.";
  }

  return undefined;
}

/** The vault documents Hermes is shown while scoping, and may name back. */
const VAULT_DOCUMENTS = new Set([
  "PROJECT.md",
  "STATUS.md",
  "TASKS.md",
  "DECISIONS.md",
  "MILESTONES.md",
]);

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

/**
 * Turns the paths Hermes named into paths a worker can open.
 *
 * Scoping shows Hermes the vault documents under headings like `PROJECT.md`,
 * and it tends to hand them back as if they lived in the repository —
 * `<repo>/PROJECT.md` — which sends the worker's first three reads into
 * nothing. A vault document named anywhere is pointed at the vault; a path
 * that exists is kept as it is; a path that exists nowhere is dropped rather
 * than passed on as an instruction to fail.
 */
export async function resolveContextFiles(
  files: readonly string[],
  where: { slug: string; repoPath?: string },
): Promise<string[]> {
  const vaultDir = path.join(agentOSRoot(), "projects", where.slug);
  const resolved: string[] = [];

  for (const entry of files) {
    const trimmed = entry.trim();
    if (!trimmed) continue;

    const base = path.basename(trimmed);

    if (VAULT_DOCUMENTS.has(base)) {
      const inVault = path.join(vaultDir, base);
      if (await exists(inVault)) {
        resolved.push(inVault);
        continue;
      }
    }

    // Relative paths are tried as repo-relative, then project-relative, then
    // vault-relative (`projects/<slug>/docs/x.md`, as the console names them).
    const candidates = path.isAbsolute(trimmed)
      ? [trimmed]
      : [
          where.repoPath ? path.join(where.repoPath, trimmed) : undefined,
          path.join(vaultDir, trimmed),
          path.join(agentOSRoot(), trimmed),
        ].filter((candidate): candidate is string => candidate !== undefined);

    for (const candidate of candidates) {
      if (await exists(candidate)) {
        resolved.push(candidate);
        break;
      }
    }
  }

  return [...new Set(resolved)];
}
