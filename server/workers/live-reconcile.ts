import { reconcileAnimateJobs } from "../designs/animate";
import { reconcileMotionJobs } from "../designs/motion";
import { landedAndInterrupted, reconcileInterruptedJobs } from "./job-manager";
import { saveJob } from "./job-store";
import { validateJob } from "./review";

/**
 * Keeps "what is running" honest after boot.
 *
 * Claude Motion (and the older motion studio) run outside this process. A
 * film that finished, crashed, or whose pid was recycled used to sit in
 * Working On as "may have finished" until the next restart. This sweep
 * settles those first, then interrupts any worker job still recorded as live
 * with nobody executing it.
 */

const SWEEP_MS = 30_000;

let timer: NodeJS.Timeout | undefined;

export async function reconcileDetachedRuns(): Promise<void> {
  await Promise.all([
    reconcileAnimateJobs().catch((error: unknown) => {
      console.error("[agentos] animate reconcile failed:", error);
    }),
    reconcileMotionJobs().catch((error: unknown) => {
      console.error("[agentos] motion reconcile failed:", error);
    }),
  ]);
  const interrupted = await reconcileInterruptedJobs("Nothing is executing this job");
  // Work that had already landed is not lost or failed: run its check again
  // and the job completes. Nothing to retry, and no one has to notice.
  for (const job of landedAndInterrupted(interrupted)) {
    void validateJob(job.id).catch(async (error: unknown) => {
      console.error(`[agentos] re-checking landed job ${job.id} failed:`, error);
      // The check could not even run. Left in validating, every sweep would
      // start it again, so say so once and stop.
      await saveJob({
        ...job,
        status: "failed",
        completedAt: new Date().toISOString(),
        error: `The work landed as ${job.integratedCommit?.slice(0, 8)}, but the check after landing could not run (${error instanceof Error ? error.message : String(error)}). Do not retry: re-run the check and the job completes.`,
      }).catch(() => undefined);
    });
  }
  if (interrupted.length > 0) {
    console.log(
      `[agentos] ${interrupted.length} worker job${interrupted.length === 1 ? "" : "s"} marked interrupted: ${interrupted.map((job) => job.id).join(", ")}`,
    );
  }
}

export function startLiveReconcile(): void {
  if (timer) return;
  timer = setInterval(() => void reconcileDetachedRuns(), SWEEP_MS);
  timer.unref?.();
}
