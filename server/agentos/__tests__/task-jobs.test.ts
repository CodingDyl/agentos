import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { WorkerJob } from "../../../shared/worker-types";

/**
 * A task's link can point at a sibling of the job that landed (a retry
 * started from an older attempt forks the chain). The family helpers and the
 * reads built on them must still find the landed job.
 */

const TASKS = "# Tasks\n\n## Now\n\n- [ ] [FT-016] The feature\n- [ ] [FT-017] Another\n\n## Done\n";

describe("job families and the task's landed job", () => {
  let vault: string;
  let ui: string;
  let previous: { root?: string; ui?: string };
  let jobs: typeof import("../../workers/job-store");
  let taskJobs: typeof import("../task-jobs");

  const save = (id: string, extra: Partial<WorkerJob> = {}) =>
    jobs.saveJob({ id, worker: "mock", requestedWorker: "mock", resolvedWorker: "mock", project: "demo", objective: "x", status: "failed", revision: 1, createdAt: "2026-12-01T10:00:00.000Z", startedAt: "2026-12-01T10:00:01.000Z", ...extra } as unknown as WorkerJob);

  before(async () => {
    vault = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-family-vault-"));
    ui = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-family-ui-"));
    previous = { root: process.env.AGENTOS_ROOT, ui: process.env.AGENTOS_UI_DIR };
    process.env.AGENTOS_ROOT = vault;
    process.env.AGENTOS_UI_DIR = ui;
    await fs.mkdir(path.join(vault, "projects", "demo"), { recursive: true });
    await fs.writeFile(path.join(vault, "projects", "demo", "TASKS.md"), TASKS);
    jobs = await import("../../workers/job-store");
    taskJobs = await import("../task-jobs");

    // E retried as A, A as B, B as C (cancelled). E retried again as D, which landed.
    await save("job_famexx");
    await save("job_famaxx", { retryOf: "job_famexx" });
    await save("job_fambxx", { retryOf: "job_famaxx" });
    await save("job_famcxx", { retryOf: "job_fambxx", status: "cancelled", createdAt: "2026-12-01T11:00:00.000Z" });
    await save("job_famdxx", { retryOf: "job_famexx", status: "completed", integratedCommit: "abc123", createdAt: "2026-12-01T12:00:00.000Z" });
    await save("job_other", { status: "completed", integratedCommit: "zzz999", createdAt: "2026-12-01T13:00:00.000Z" });
    await taskJobs.saveTaskLink({ project: "demo", taskId: "FT-016", jobId: "job_famcxx", delegatedAt: "2026-12-01T11:00:00.000Z" });
  });

  after(async () => {
    if (previous.root === undefined) delete process.env.AGENTOS_ROOT;
    else process.env.AGENTOS_ROOT = previous.root;
    if (previous.ui === undefined) delete process.env.AGENTOS_UI_DIR;
    else process.env.AGENTOS_UI_DIR = previous.ui;
    await Promise.all([vault, ui].map((dir) => fs.rm(dir, { recursive: true, force: true })));
  });

  it("knows which jobs are one family", async () => {
    assert.equal(await taskJobs.sameJobFamily("job_famcxx", "job_famdxx"), true);
    assert.equal(await taskJobs.sameJobFamily("job_famcxx", "job_famexx"), true);
    assert.equal(await taskJobs.sameJobFamily("job_famcxx", "job_other"), false);
  });

  it("makes the completion proposal ready with the landed family job, without writing the link", async () => {
    const { proposeCompletion } = await import("../task-completion");
    const link = await taskJobs.readTaskLink("demo", "FT-016");
    const linked = await jobs.readJob(link!.jobId);

    const before = await proposeCompletion("demo", "FT-016", linked);
    assert.equal(before?.ready, false, "the cancelled job alone is not ready");
    assert.match(before?.blockedReason ?? "", /cancelled/);

    const proposal = await proposeCompletion("demo", "FT-016", await taskJobs.landedJobFor(linked));
    assert.equal(proposal?.ready, true);
    assert.equal(proposal?.jobId, "job_famdxx");
    assert.equal((await taskJobs.readTaskLink("demo", "FT-016"))?.jobId, "job_famcxx", "a read does not move the link");
  });

  it("never picks a landed job from another family", async () => {
    await save("job_lonely", { status: "cancelled" });
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_lonely"))!))?.id, "job_lonely");
  });

  it("shows the landed family job in the task delegations", async () => {
    const { taskDelegations } = await import("../task-delegation");
    const entry = (await taskDelegations("demo")).find((item) => item.taskId === "FT-016");
    assert.equal(entry?.jobId, "job_famdxx");
    assert.equal(entry?.status, "completed");
  });

  it("does not hang on a retryOf cycle", async () => {
    await save("job_cycy1", { retryOf: "job_cycy2" });
    await save("job_cycy2", { retryOf: "job_cycy1", status: "completed", integratedCommit: "c1c1c1", createdAt: "2026-12-01T14:00:00.000Z" });
    assert.equal(await taskJobs.sameJobFamily("job_cycy1", "job_cycy2"), true);
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_cycy1"))!))?.id, "job_cycy2");
  });

  it("keeps the linked job when it is open work, or when the landed sibling is older", async () => {
    await save("job_nrroot", { createdAt: "2026-12-02T10:00:00.000Z", status: "completed", integratedCommit: "aaa111" });
    for (const status of ["running", "awaiting_review", "failed"] as const) {
      const id = `job_nr${status}`;
      await save(id, { retryOf: "job_nrroot", status, createdAt: "2026-12-02T11:00:00.000Z" });
      assert.equal((await taskJobs.landedJobFor((await jobs.readJob(id))!))?.id, id, status);
    }
    // Landed sibling newer than an open linked job: still the linked job.
    await save("job_nrnewer", { retryOf: "job_nrroot", status: "completed", integratedCommit: "bbb222", createdAt: "2026-12-02T12:00:00.000Z" });
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_nrawaiting_review"))!))?.id, "job_nrawaiting_review");
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_nrrunning"))!))?.id, "job_nrrunning");
  });

  it("keeps a cancelled linked job when the landed sibling is older, and takes the newest of several newer ones", async () => {
    await save("job_ncroot", { createdAt: "2026-12-03T10:00:00.000Z", status: "completed", integratedCommit: "ccc333" });
    await save("job_nccancel", { retryOf: "job_ncroot", status: "cancelled", createdAt: "2026-12-03T11:00:00.000Z" });
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_nccancel"))!))?.id, "job_nccancel");

    await save("job_ncnew1", { retryOf: "job_ncroot", status: "completed", integratedCommit: "ddd444", createdAt: "2026-12-03T12:00:00.000Z" });
    await save("job_ncnew2", { retryOf: "job_ncnew1", status: "completed", integratedCommit: "eee555", createdAt: "2026-12-03T13:00:00.000Z" });
    assert.equal((await taskJobs.landedJobFor((await jobs.readJob("job_nccancel"))!))?.id, "job_ncnew2");
  });
});
