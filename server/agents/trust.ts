import type { AgentReviewedJob, AgentTrust } from "../../shared/agent-types";
import type { FrictionItem } from "../../shared/friction-types";
import type { WorkerJob } from "../../shared/worker-types";
import { jobSummary } from "./spend";

export const TRUST_WINDOW = 20;

function correctionsByJob(corrections: readonly FrictionItem[]): Map<string, Set<string>> {
  const byJob = new Map<string, Set<string>>();
  for (const item of corrections) {
    const jobId = item.source?.jobId;
    if (item.kind !== "correction" || !item.source || !jobId) continue;
    const types = byJob.get(jobId) ?? new Set<string>();
    types.add(item.source.type);
    byJob.set(jobId, types);
  }
  return byJob;
}

/** Decided jobs, newest first, ties broken on id so the window edge is stable. */
function decidedJobs(jobs: readonly WorkerJob[], window: number): WorkerJob[] {
  return jobs
    .filter((job) => (job.status === "completed" && Boolean(job.approvedAt)) || job.status === "rejected")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, window);
}

/**
 * How often a specialist's work was approved without the owner correcting it.
 *
 * Display only. Only owner corrections count (Friction items); the automatic
 * review loop's `job.revision` is ignored on purpose. Decided means a person
 * approved the job or rejected it; open and failed jobs are left out.
 */
export function trustForAgent(
  jobs: readonly WorkerJob[],
  corrections: readonly FrictionItem[],
  window: number = TRUST_WINDOW,
): AgentTrust {
  const byJob = correctionsByJob(corrections);
  const decided = decidedJobs(jobs, window);

  let approvedFirstTime = 0;
  let sentBack = 0;
  let rejected = 0;
  for (const job of decided) {
    const types = byJob.get(job.id);
    if (job.status === "rejected") rejected += 1;
    if (types && (types.has("job-revision") || types.has("visual-revision"))) sentBack += 1;
    if (job.status === "completed" && !types) approvedFirstTime += 1;
  }
  return { decided: decided.length, approvedFirstTime, sentBack, rejected, window };
}

/** The same decided jobs, newest first, each flagged first time or not. Derived, never stored. */
export function reviewedJobs(
  jobs: readonly WorkerJob[],
  corrections: readonly FrictionItem[],
  window: number = TRUST_WINDOW,
): AgentReviewedJob[] {
  const byJob = correctionsByJob(corrections);
  return decidedJobs(jobs, window).map((job) => ({
    job: jobSummary(job),
    firstTime: job.status === "completed" && !byJob.has(job.id),
  }));
}
