import type { JobOverlap, WorkerJob } from "../../shared/worker-types";
import fs from "node:fs/promises";
import { git, uncommittedFiles } from "../agentos/git";
import { holding, isRunning } from "./job-manager";
import { appendEvent, listJobs, readJob } from "./job-store";
import { updateJobToLatest } from "./review";
import { createWorkerEvent } from "./worker";
import { headCommit } from "./worktree";

/**
 * Which waiting jobs change the same files.
 *
 * Finished jobs wait for a person. When one lands the branch moves, and any
 * other waiting job that changed the same files hits a merge conflict much
 * later, when the owner finally brings it up to date. This module shows the
 * clash early and, after a landing, brings those jobs up to date straight away.
 * It never starts a worker or a review: a conflict is only recorded, and the
 * job page then offers "Resolve the conflict".
 */

const WAITING = ["awaiting_review", "changes_required"];

function isWaiting(job: WorkerJob): boolean {
  return WAITING.includes(job.status);
}

/** The first non-empty line of the objective, as the job page titles it. */
function titleOf(objective: string, max = 140): string {
  const first = objective.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? objective.trim();
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/**
 * The files the job itself changed: everything that differs from the last
 * commit it shares with its branch, committed or not, new files included.
 * Not `filesTheJobWrites`: that diffs against the branch's head, so it also
 * lists newer branch work the job never touched. `undefined` when unreadable.
 */
export async function filesTheJobChanged(job: WorkerJob): Promise<Set<string> | undefined> {
  if (!job.worktreePath || !job.sourceRepoPath) return undefined;

  try {
    const head = await headCommit(job.sourceRepoPath);
    if (!head) return undefined;

    const { stdout: base } = await git(job.worktreePath, ["merge-base", "HEAD", head]);
    const { stdout } = await git(job.worktreePath, ["diff", "--name-only", "-z", base.trim()]);
    const tracked = stdout.split("\0").filter(Boolean);
    const untracked = (await uncommittedFiles(job.worktreePath)).filter((entry) => entry.untracked).map((entry) => entry.path);

    return new Set([...tracked, ...untracked]);
  } catch {
    return undefined;
  }
}

/** For each other job, the sorted files it shares with `mine`. Jobs sharing none are left out. */
export function overlapBetween(
  mine: ReadonlySet<string>,
  others: readonly { job: WorkerJob; files: ReadonlySet<string> }[],
): { job: WorkerJob; files: string[] }[] {
  const found: { job: WorkerJob; files: string[] }[] = [];

  for (const other of others) {
    const shared = [...other.files].filter((file) => mine.has(file)).sort();
    if (shared.length > 0) found.push({ job: other.job, files: shared });
  }

  return found;
}

async function exists(dir: string): Promise<boolean> {
  try {
    await fs.access(dir);
    return true;
  } catch {
    return false;
  }
}

/** Waiting jobs on the same repository, with a checkout that still exists. */
async function waitingSiblings(job: WorkerJob): Promise<WorkerJob[]> {
  const jobs = await listJobs(500);
  const siblings: WorkerJob[] = [];

  for (const other of jobs) {
    if (other.id === job.id || other.sourceRepoPath !== job.sourceRepoPath) continue;
    if (!isWaiting(other) || !other.worktreePath) continue;
    if (await exists(other.worktreePath)) siblings.push(other);
  }

  return siblings;
}

/** The waiting jobs that change some of the same files as this one, most shared files first. */
export async function jobOverlaps(jobId: string): Promise<JobOverlap[]> {
  const job = await readJob(jobId);
  if (!job || !job.worktreePath || !job.sourceRepoPath) return [];

  const mine = await filesTheJobChanged(job);
  if (!mine || mine.size === 0) return [];

  const others: { job: WorkerJob; files: Set<string> }[] = [];
  for (const sibling of await waitingSiblings(job)) {
    const files = await filesTheJobChanged(sibling);
    if (files) others.push({ job: sibling, files });
  }

  return overlapBetween(mine, others)
    .map(({ job: other, files }) => ({ jobId: other.id, title: titleOf(other.objective), status: other.status, files }))
    .sort((a, b) => b.files.length - a.files.length || a.title.localeCompare(b.title));
}

function overlapNote(files: readonly string[]): string {
  const shown = files.slice(0, 5).join(", ");
  const more = files.length > 5 ? ` and ${files.length - 5} more` : "";
  return `Another job landed and changed files this job also changes (${shown}${more}). Bringing this job up to date now.`;
}

/** One refresh at a time, so two landings in a row never merge into the same checkout together. */
let refreshing: Promise<void> = Promise.resolve();

/**
 * After a job lands: brings each waiting job that changes the same files up to
 * date with the branch, one after another. A job that does not overlap, or
 * whose files cannot be read, is left untouched. A conflict is recorded by the
 * merge itself. One failing job does not stop the rest.
 */
export function refreshOverlappingJobs(landed: WorkerJob): Promise<void> {
  const next = refreshing.then(() => refreshAll(landed)).catch((error) => {
    console.error("[agentos] refreshing overlapping jobs failed:", error);
  });
  refreshing = next;
  return next;
}

async function refreshAll(landed: WorkerJob): Promise<void> {
  if (!landed.sourceRepoPath) return;

  const head = await headCommit(landed.sourceRepoPath);
  if (!head) return;

  for (const candidate of await waitingSiblings(landed)) {
    try {
      await refreshOne(candidate.id, landed.sourceRepoPath, head);
    } catch (error) {
      console.error(`[agentos] could not bring ${candidate.id} up to date after a landing:`, error);
    }
  }
}

async function refreshOne(jobId: string, source: string, head: string): Promise<void> {
  // Read again: an earlier job in the sequence took time, and this one may have started or moved on.
  const job = await readJob(jobId);
  if (!job || !isWaiting(job) || isRunning(job.id) || !job.worktreePath || !job.baseCommit) return;

  const { stdout } = await git(source, ["diff", "--name-only", "-z", job.baseCommit, head]);
  const branchChanged = new Set(stdout.split("\0").filter(Boolean));
  const mine = await filesTheJobChanged(job);
  if (!mine) return;

  const shared = [...mine].filter((file) => branchChanged.has(file)).sort();
  if (shared.length === 0) return;

  await holding(job.id, async () => {
    await appendEvent(createWorkerEvent(job.id, "job.progress", overlapNote(shared)));
    await updateJobToLatest(job.id);
  });
}
