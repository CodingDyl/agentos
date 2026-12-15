import fs from "node:fs/promises";
import path from "node:path";
import type { TaskJobLink } from "../../shared/delegation-types";
import type { WorkerJob } from "../../shared/worker-types";
import { listJobs, readJob } from "../workers/job-store";
import { uiStateDir } from "./session-store";

/**
 * Which worker job belongs to which project task.
 *
 * A deliberately thin file, and deliberately not in the vault. `TASKS.md` is
 * the project's own account of itself, written by a person and read by one;
 * an execution id is machinery, and putting one in there would mean every
 * delegation edited a hand-written file to record something the project does
 * not care about.
 *
 * So the mapping lives in AgentOS's own state, keyed `project:taskId`. Losing
 * this file loses the link between a task and its job — an inconvenience, not
 * a corruption: the jobs are still there and the tasks are still there.
 */

function linksFile(): string {
  return path.join(uiStateDir(), "task-jobs.json");
}

/** The key one task is filed under. Ids are case-insensitive in the vault. */
export function taskKey(project: string, taskId: string): string {
  return `${project.trim().toLowerCase()}:${taskId.trim().toUpperCase()}`;
}

type LinkFile = Record<string, TaskJobLink>;

/**
 * Reads the whole mapping.
 *
 * A file that cannot be read or parsed is treated as empty rather than thrown
 * on: a corrupted mapping must not take the projects screen down with it, and
 * the worst case is that a delegation looks un-delegated.
 */
export async function readTaskLinks(): Promise<LinkFile> {
  try {
    const contents = await fs.readFile(linksFile(), "utf8");
    const parsed: unknown = JSON.parse(contents);

    return typeof parsed === "object" && parsed !== null
      ? (parsed as LinkFile)
      : {};
  } catch {
    return {};
  }
}

/** Every link recorded for one project. */
export async function projectTaskLinks(
  project: string,
): Promise<TaskJobLink[]> {
  const links = await readTaskLinks();
  const prefix = `${project.trim().toLowerCase()}:`;

  return Object.entries(links)
    .filter(([key]) => key.startsWith(prefix))
    .map(([, link]) => link);
}

export async function readTaskLink(
  project: string,
  taskId: string,
): Promise<TaskJobLink | undefined> {
  return (await readTaskLinks())[taskKey(project, taskId)];
}

/**
 * Writes one link, atomically.
 *
 * The whole file is rewritten through a temporary because it is small and
 * because a half-written mapping would be worse than a stale one: a truncated
 * JSON file reads as no delegations at all, which would offer to delegate work
 * that is already running.
 */
export async function saveTaskLink(link: TaskJobLink): Promise<void> {
  const links = await readTaskLinks();

  links[taskKey(link.project, link.taskId)] = link;

  await writeTaskLinks(links);
}

/** Drops a task's job link so it can be delegated again. */
export async function deleteTaskLink(project: string, taskId: string): Promise<boolean> {
  const links = await readTaskLinks();
  const key = taskKey(project, taskId);
  if (!(key in links)) return false;
  delete links[key];
  await writeTaskLinks(links);
  return true;
}

async function writeTaskLinks(links: LinkFile): Promise<void> {
  await fs.mkdir(uiStateDir(), { recursive: true });

  const target = linksFile();
  const temporary = `${target}.${process.pid}.tmp`;

  await fs.writeFile(temporary, `${JSON.stringify(links, null, 2)}\n`, "utf8");
  await fs.rename(temporary, target);
}

// ---------------------------------------------------------------------------
// Job families.
//
// A retry is a new job with `retryOf` set. Retrying an attempt that is not the
// newest (the job page of the original, say) forks the chain, so the task's
// link can point at a sibling of the job that finally lands. Two jobs are one
// family when their `retryOf` chains reach the same root.

type JobLookup = (id: string) => Promise<WorkerJob | undefined>;

/** The job and every job it is a retry of, nearest first. Safe against cycles. */
async function retryChain(jobId: string, lookup: JobLookup): Promise<string[]> {
  const ids: string[] = [];
  let current: string | undefined = jobId;
  while (current && !ids.includes(current)) {
    ids.push(current);
    current = (await lookup(current))?.retryOf;
  }
  return ids;
}

function sharesFamily(a: string, b: string, chainA: string[], chainB: string[]): boolean {
  return a === b || chainA.includes(b) || chainB.includes(a) || chainA[chainA.length - 1] === chainB[chainB.length - 1];
}

/** True when two jobs are the same job or reach the same root through `retryOf`. */
export async function sameJobFamily(a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  return sharesFamily(a, b, await retryChain(a, readJob), await retryChain(b, readJob));
}

/** The link whose job is `jobId`, or failing that a job of the same family. */
export async function linkForJobFamily(links: readonly TaskJobLink[], jobId: string): Promise<TaskJobLink | undefined> {
  const exact = links.find((entry) => entry.jobId === jobId);
  if (exact) return exact;
  for (const entry of links) {
    if (await sameJobFamily(entry.jobId, jobId)) return entry;
  }
  return undefined;
}

const hasLanded = (job: WorkerJob): boolean => job.status === "completed" && Boolean(job.integratedCommit);

/** Statuses that mean the attempt is over without landing. Anything else is open work. */
const DEAD = new Set<WorkerJob["status"]>(["cancelled", "failed", "rejected"]);

/**
 * The job that stands for a task's work. The linked job itself, unless it is
 * dead (cancelled, failed or rejected) and a job of its family that was
 * created after it has landed; then the newest such landed job. A job that is
 * running, waiting for review or integrating is never replaced, and neither is
 * one with only older landed siblings (newer work is open or was abandoned).
 * A pure read: the link itself is corrected when the task is completed.
 * `jobs` lets a caller that asks many times share one listing.
 */
export async function landedJobFor(
  job: WorkerJob | undefined,
  jobs: () => Promise<WorkerJob[]> = () => listJobs(500),
): Promise<WorkerJob | undefined> {
  if (!job || !DEAD.has(job.status)) return job;

  const all = await jobs();
  const byId = new Map(all.map((entry) => [entry.id, entry]));
  const lookup: JobLookup = async (id) => byId.get(id) ?? readJob(id);
  const own = await retryChain(job.id, lookup);
  const since = Date.parse(job.createdAt);

  const landed = all
    .filter((entry) => hasLanded(entry) && Date.parse(entry.createdAt) > since)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

  for (const candidate of landed) {
    if (sharesFamily(job.id, candidate.id, own, await retryChain(candidate.id, lookup))) return candidate;
  }
  return job;
}
