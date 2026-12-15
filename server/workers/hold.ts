import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  HeldJobSchema,
  RetryJobInputSchema,
  type HeldJob,
  type JobOverlap,
  type RetryJobInput,
  type WorkerJob,
  type WorkerJobRequest,
} from "../../shared/worker-types";
import { uiStateDir } from "../agentos/session-store";
import { git } from "../agentos/git";
import { IN_FLIGHT, isRunning, repoPathForRetry, retryJob, startJob } from "./job-manager";
import { appendEvent, listJobs, readJob } from "./job-store";
import { filesTheJobChanged } from "./overlap";
import { createWorkerEvent } from "./worker";

/**
 * Holding a job that will probably clash, before it starts.
 *
 * A new job's files are unknown until it has run, so the match is a plain
 * guess from the words of the request: a file is "named" when the text gives
 * its path, its file name, its folder (the folder itself, not another file
 * inside it), or lists it as context. No model is
 * involved. A held job starts by itself once the open job in front of it has
 * landed, or when the owner says "start anyway".
 */

const WAITING = ["awaiting_review", "changes_required"];

/** Names too common to say anything about a job's files. */
const GENERIC_NAME = /^(index|types|utils)\.[^.]+$|^readme\.[^.]+$|^package(-lock)?\.json$/i;

/** The first non-empty line of the objective, as the job page titles it. */
function titleOf(objective: string, max = 140): string {
  const first = objective.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? objective.trim();
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** What may follow a folder name: end, whitespace, punctuation, or a full stop that ends a sentence. */
const FOLDER_END = "$|\\s|[,;:!?)\\]}'\"`*]|\\.(?![\\w-])";

/**
 * True when the text names the folder itself: `dir`, `dir/`, `dir/*` or `dir/**`.
 * A path that goes on into the folder (`dir/file.ts`, `dir/sub/x.tsx`) names
 * that file, not the folder. `directory` must be lower case.
 */
function namesFolder(haystack: string, directory: string): boolean {
  return new RegExp(`(?<![a-z0-9_./-])${escapeRegExp(directory)}(?:/(?=${FOLDER_END})|(?=${FOLDER_END}))`).test(haystack);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Context files relative to the repository, with forward slashes. */
export function normaliseContextFiles(files: readonly string[] | undefined, repo: string | undefined): string[] {
  const result: string[] = [];
  for (const file of files ?? []) {
    let relative = file.trim();
    if (!relative) continue;
    if (path.isAbsolute(relative) && repo) relative = path.relative(repo, relative);
    relative = relative.split(path.sep).join("/").replace(/^\.\//, "");
    if (relative && !relative.startsWith("../")) result.push(relative);
  }
  return result;
}

/**
 * The files among `files` that the request text names. Pure: no git, no disk.
 * Everything is compared case-insensitively.
 */
export function namedFiles(text: string, contextFiles: readonly string[], files: Iterable<string>): string[] {
  const haystack = text.toLowerCase();
  const context = new Set(contextFiles.map((file) => file.toLowerCase()));
  const named: string[] = [];

  for (const file of files) {
    const lower = file.toLowerCase();
    const base = path.posix.basename(lower);
    const directory = path.posix.dirname(lower);

    const byPath = haystack.includes(lower);
    const byName =
      base.length >= 6 &&
      !GENERIC_NAME.test(base) &&
      new RegExp(`(?<![a-z0-9_.-])${escapeRegExp(base)}(?![a-z0-9_-])(?!\\.[a-z0-9])`).test(haystack);
    const byFolder = directory !== "." && directory.split("/").length >= 3 && namesFolder(haystack, directory);
    const byContext = context.has(lower);

    if (byPath || byName || byFolder || byContext) named.push(file);
  }

  return named.sort();
}

/** The words of a request that say which files it is about. */
export function requestText(
  parts: Pick<WorkerJobRequest, "objective" | "desiredOutcome" | "scope" | "acceptanceCriteria" | "constraints" | "contextFiles">,
): string {
  return [
    parts.objective,
    parts.desiredOutcome,
    parts.scope,
    ...(parts.acceptanceCriteria ?? []),
    ...(parts.constraints ?? []),
    ...(parts.contextFiles ?? []),
  ]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join("\n");
}

async function realOrResolved(value: string): Promise<string> {
  try {
    return await fs.realpath(value);
  } catch {
    return path.resolve(value);
  }
}

/** The repository root a start from this folder would work in, as far as can be read without changing anything. */
async function repositoryRoot(folder: string): Promise<string> {
  const real = await realOrResolved(folder);
  try {
    const { stdout } = await git(real, ["rev-parse", "--show-toplevel"]);
    return await realOrResolved(stdout.trim());
  } catch {
    return real;
  }
}

async function exists(dir: string): Promise<boolean> {
  try {
    await fs.access(dir);
    return true;
  } catch {
    return false;
  }
}

/** The job and every job it is a retry of. */
async function lineage(jobId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  let current: string | undefined = jobId;
  while (current && !ids.has(current)) {
    ids.add(current);
    current = (await readJob(current))?.retryOf;
  }
  return ids;
}

export interface ClashInput {
  text: string;
  contextFiles?: readonly string[];
  /** The folder the new job would work in. Without one there is nothing to compare. */
  repoPath?: string;
  /** Jobs that never count as "in front": the job being retried and what it was a retry of. */
  exclude?: ReadonlySet<string>;
}

/**
 * The open jobs in front of this one that change files the text names.
 * Same repository, a checkout that still exists, and waiting for review or
 * still running. Sorted like `jobOverlaps`: most files first.
 */
export async function findClashes(input: ClashInput): Promise<JobOverlap[]> {
  if (!input.repoPath?.trim()) return [];

  const root = await repositoryRoot(input.repoPath);
  const context = [...normaliseContextFiles(input.contextFiles, root), ...normaliseContextFiles(input.contextFiles, path.resolve(input.repoPath))];
  const clashes: JobOverlap[] = [];

  for (const other of await listJobs(500)) {
    if (input.exclude?.has(other.id)) continue;
    if (!other.sourceRepoPath || !other.worktreePath) continue;
    if (!WAITING.includes(other.status) && !IN_FLIGHT.includes(other.status) && !isRunning(other.id)) continue;
    if ((await realOrResolved(other.sourceRepoPath)) !== root) continue;
    if (!(await exists(other.worktreePath))) continue;

    const files = await filesTheJobChanged(other);
    if (!files) continue;

    const named = namedFiles(input.text, context, files);
    if (named.length > 0) {
      clashes.push({ jobId: other.id, title: titleOf(other.objective), status: other.status, files: named });
    }
  }

  return clashes.sort((a, b) => b.files.length - a.files.length || a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------------------
// Held jobs, kept in AgentOS's own state like the milestone queue.

const StoredHeldSchema = HeldJobSchema.extend({
  request: z.custom<WorkerJobRequest>((value) => typeof value === "object" && value !== null).optional(),
  retry: z.object({ jobId: z.string(), options: RetryJobInputSchema }).optional(),
});

type StoredHeld = z.infer<typeof StoredHeldSchema>;

function heldFile(): string {
  return path.join(uiStateDir(), "held-jobs.json");
}

/** A broken or missing file is an empty list. Items that do not parse are dropped. */
export async function readHeld(): Promise<StoredHeld[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(heldFile(), "utf8"));
    const list = Array.isArray(parsed) ? parsed : [];
    return list
      .flatMap((entry) => {
        const item = StoredHeldSchema.safeParse(entry);
        return item.success && (item.data.request || item.data.retry) ? [item.data] : [];
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

async function writeHeld(items: StoredHeld[]): Promise<void> {
  await fs.mkdir(path.dirname(heldFile()), { recursive: true });
  const temporary = `${heldFile()}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(items, null, 2)}\n`, "utf8");
  await fs.rename(temporary, heldFile());
}

/** One read-change-write at a time, so two callers never overwrite each other's change. */
let storing: Promise<unknown> = Promise.resolve();

function changeHeld<T>(change: (items: StoredHeld[]) => T | Promise<T>): Promise<T> {
  const next = storing.then(async () => {
    const items = await readHeld();
    const result = await change(items);
    await writeHeld(items);
    return result;
  });
  storing = next.catch(() => undefined);
  return next;
}

/** What the page gets: no stored request. */
export function heldView(item: StoredHeld): HeldJob {
  return HeldJobSchema.parse({
    id: item.id,
    createdAt: item.createdAt,
    project: item.project,
    title: item.title,
    kind: item.kind,
    waitingOn: item.waitingOn,
    ...(item.error ? { error: item.error } : {}),
  });
}

export async function listHeldJobs(): Promise<HeldJob[]> {
  return (await readHeld()).map(heldView);
}

function newHeldId(): string {
  return `held_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

async function store(item: Omit<StoredHeld, "id" | "createdAt" | "kind">, kind: StoredHeld["kind"]): Promise<HeldJob> {
  const held: StoredHeld = { ...item, id: newHeldId(), createdAt: new Date().toISOString(), kind };
  await changeHeld((items) => {
    items.push(held);
  });
  return heldView(held);
}

/**
 * For `POST /api/worker-jobs`: held when an open job in front changes files
 * the request names, otherwise `undefined` and the caller starts as usual.
 */
export async function holdStartIfClashing(request: WorkerJobRequest): Promise<HeldJob | undefined> {
  if (!request.repoPath?.trim()) return undefined;

  const clashes = await findClashes({ text: requestText(request), contextFiles: request.contextFiles, repoPath: request.repoPath });
  if (clashes.length === 0) return undefined;

  return store({ project: request.project, title: titleOf(request.objective), waitingOn: clashes, request }, "start");
}

/** What a retry's text and folder will be, from the job and the edits. */
async function retryClashInput(previous: WorkerJob, options: RetryJobInput): Promise<ClashInput> {
  return {
    text: requestText({
      objective: options.objective?.trim() || previous.objective,
      desiredOutcome: options.desiredOutcome !== undefined ? options.desiredOutcome : previous.desiredOutcome,
      scope: options.scope !== undefined ? options.scope : previous.scope,
      acceptanceCriteria: options.acceptanceCriteria?.length ? options.acceptanceCriteria : previous.acceptanceCriteria,
      constraints: options.constraints ?? previous.constraints,
      contextFiles: previous.contextFiles,
    }),
    contextFiles: previous.contextFiles,
    repoPath: options.repoPath?.trim() || (await repoPathForRetry(previous)),
    exclude: await lineage(previous.id),
  };
}

/** For `POST /api/worker-jobs/:id/retry`. The previous job is not touched. */
export async function holdRetryIfClashing(jobId: string, options: RetryJobInput): Promise<HeldJob | undefined> {
  const previous = await readJob(jobId);
  if (!previous) return undefined;

  const clashes = await findClashes(await retryClashInput(previous, options));
  if (clashes.length === 0) return undefined;

  const kept: RetryJobInput = { ...options };
  delete kept.startAnyway;
  return store(
    { project: previous.project, title: titleOf(options.objective?.trim() || previous.objective), waitingOn: clashes, retry: { jobId, options: kept } },
    "retry",
  );
}

async function launch(item: StoredHeld): Promise<{ job?: WorkerJob; error?: string }> {
  try {
    if (item.request) return await startJob(item.request);
    if (item.retry) return await retryJob(item.retry.jobId, item.retry.options);
    return { error: "That held job has nothing to start." };
  } catch (error) {
    console.error("[agentos] could not start a held job:", error);
    return { error: "The held job could not be started." };
  }
}

/** Takes an item out of the list. A second caller finds nothing, so nothing starts twice. */
function takeHeld(id: string): Promise<StoredHeld | undefined> {
  return changeHeld((items) => {
    const index = items.findIndex((item) => item.id === id);
    return index < 0 ? undefined : items.splice(index, 1)[0];
  });
}

/** Puts an item back with the reason it did not start. */
async function putBack(item: StoredHeld, error: string): Promise<void> {
  await changeHeld((items) => {
    items.push({ ...item, error });
  });
}

/** Starts a held job now, whatever is in front. `notFound` when it is gone. */
export async function startHeldNow(id: string): Promise<{ job?: WorkerJob; error?: string; notFound?: boolean }> {
  const item = await takeHeld(id);
  if (!item) return { notFound: true };

  const started = await launch(item);
  if (!started.job) {
    const error = started.error ?? "That job could not be started.";
    await putBack(item, error);
    return { error };
  }
  return { job: started.job };
}

/** Removes a held job and starts nothing. */
export async function removeHeld(id: string): Promise<boolean> {
  return (await takeHeld(id)) !== undefined;
}

async function clashInputFor(item: StoredHeld): Promise<ClashInput | undefined> {
  if (item.request) {
    return { text: requestText(item.request), contextFiles: item.request.contextFiles, repoPath: item.request.repoPath };
  }
  if (item.retry) {
    const previous = await readJob(item.retry.jobId);
    return previous ? retryClashInput(previous, item.retry.options) : undefined;
  }
  return undefined;
}

/** True while the job in front still counts: it exists and has not landed or been rejected. */
async function stillInFront(jobId: string, ended: ReadonlySet<string>): Promise<boolean> {
  if (ended.has(jobId)) return false;
  const job = await readJob(jobId);
  return Boolean(job) && job!.status !== "completed" && job!.status !== "rejected";
}

/** Serialises releases, as slice A's refreshOverlappingJobs does. */
let releasing: Promise<void> = Promise.resolve();

/**
 * After a job landed or was rejected: lets go of the held jobs that were
 * waiting on it (or on a job it replaced), one after another, oldest first.
 * A failed or cancelled job in front does not release anything: it will
 * probably be retried, and that retry landing releases through the lineage.
 */
export function releaseHeldJobs(endedJobId: string): Promise<void> {
  const next = releasing.then(() => releaseAll(endedJobId)).catch((error) => {
    console.error("[agentos] releasing held jobs failed:", error);
  });
  releasing = next;
  return next;
}

async function releaseAll(endedJobId: string): Promise<void> {
  const ended = await lineage(endedJobId);
  const endedTitle = titleOf((await readJob(endedJobId))?.objective ?? "the job in front");

  for (const item of await readHeld()) {
    try {
      await releaseOne(item.id, ended, endedTitle);
    } catch (error) {
      console.error(`[agentos] could not release held job ${item.id}:`, error);
    }
  }
}

async function releaseOne(id: string, ended: ReadonlySet<string>, endedTitle: string): Promise<void> {
  // Read again: an earlier release in this sequence took time.
  const item = (await readHeld()).find((entry) => entry.id === id);
  if (!item) return;

  const remaining: JobOverlap[] = [];
  for (const entry of item.waitingOn) {
    if (await stillInFront(entry.jobId, ended)) remaining.push(entry);
  }

  if (remaining.length === item.waitingOn.length) return;

  if (remaining.length > 0) {
    await changeHeld((items) => {
      const current = items.find((entry) => entry.id === id);
      if (current) current.waitingOn = remaining;
    });
    return;
  }

  // Nothing in front any more. Another job may have come in since, so look again.
  // The ended job and what it replaced are done with, even if a replaced job's checkout still waits.
  const input = await clashInputFor(item);
  const again = input ? await findClashes({ ...input, exclude: new Set([...(input.exclude ?? []), ...ended]) }) : [];
  if (again.length > 0) {
    await changeHeld((items) => {
      const current = items.find((entry) => entry.id === id);
      if (current) current.waitingOn = again;
    });
    return;
  }

  const taken = await takeHeld(id);
  if (!taken) return;

  const started = await launch(taken);
  if (!started.job) {
    await putBack(taken, started.error ?? "That job could not be started.");
    return;
  }

  await appendEvent(
    createWorkerEvent(started.job.id, "job.progress", `Started now that ${endedTitle} is no longer in front. It was held because both name the same files.`),
  );
}
