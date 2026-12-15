import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import type { WorkerJob } from "../../../shared/worker-types";

const run = promisify(execFile);

describe("overlapBetween", () => {
  it("lists shared files sorted and leaves out jobs that share none", async () => {
    const { overlapBetween } = await import("../overlap");
    const a = { id: "a" } as WorkerJob;
    const b = { id: "b" } as WorkerJob;
    const found = overlapBetween(new Set(["z.ts", "a.ts", "m.ts"]), [
      { job: a, files: new Set(["z.ts", "a.ts", "other.ts"]) },
      { job: b, files: new Set(["nothing.ts"]) },
    ]);
    assert.deepEqual(found, [{ job: a, files: ["a.ts", "z.ts"] }]);
  });
});

describe("overlap between waiting jobs", () => {
  let ui: string;
  let repo: string;
  let previousUi: string | undefined;
  let overlap: typeof import("../overlap");
  let store: typeof import("../job-store");
  let worktrees: typeof import("../worktree");

  const git = async (cwd: string, ...args: string[]) => (await run("git", args, { cwd })).stdout.trim();

  async function waitingJob(id: string, objective: string, status = "awaiting_review") {
    const base = await git(repo, "rev-parse", "HEAD");
    const created = await worktrees.createWorktree(repo, id, base);
    await store.saveJob({
      id,
      worker: "mock",
      requestedWorker: "mock",
      resolvedWorker: "mock",
      project: "demo",
      objective,
      status,
      revision: 1,
      createdAt: new Date().toISOString(),
      repoPath: repo,
      sourceRepoPath: repo,
      worktreePath: created.path,
      baseCommit: created.baseRef,
      targetBranch: "main",
      review: { jobId: id, verdict: "pass", summary: "ok", issues: [], acceptanceCriteria: [], reviewedAt: new Date().toISOString() },
      validationCommands: [],
    } as never);
    return created;
  }

  /** Ten lines, so an edit to the first and an edit to the last merge cleanly. */
  function lines(first = "l1", last = "l10"): string {
    return [first, "l2", "l3", "l4", "l5", "l6", "l7", "l8", "l9", last].join("\n") + "\n";
  }

  async function land(file: string, contents: string) {
    await fs.writeFile(path.join(repo, file), contents);
    await git(repo, "add", "-A");
    await git(repo, "commit", "-m", `land ${file}`);
  }

  async function landed(): Promise<WorkerJob> {
    return { id: "job_landed", sourceRepoPath: repo } as WorkerJob;
  }

  before(async () => {
    ui = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-overlap-ui-"));
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-overlap-repo-"));
    previousUi = process.env.AGENTOS_UI_DIR;
    process.env.AGENTOS_UI_DIR = ui;

    await git(repo, "init", "-b", "main");
    await git(repo, "config", "user.email", "t@localhost");
    await git(repo, "config", "user.name", "T");
    for (const file of ["shared.txt", "other.txt", "third.txt"]) await fs.writeFile(path.join(repo, file), lines());
    await git(repo, "add", "-A");
    await git(repo, "commit", "-m", "first");

    overlap = await import("../overlap");
    store = await import("../job-store");
    worktrees = await import("../worktree");
  });

  after(async () => {
    if (previousUi === undefined) delete process.env.AGENTOS_UI_DIR;
    else process.env.AGENTOS_UI_DIR = previousUi;
    await fs.rm(ui, { recursive: true, force: true });
    await fs.rm(repo, { recursive: true, force: true });
  });

  it("filesTheJobChanged lists committed, uncommitted and new files, not newer branch work", async () => {
    const created = await waitingJob("job_ov_files000000000", "Files");
    await fs.writeFile(path.join(created.path, "shared.txt"), "job\n");
    await fs.writeFile(path.join(created.path, "brand-new.txt"), "new\n");
    await land("third.txt", "branch moved\n");

    const job = await store.readJob("job_ov_files000000000");
    const files = await overlap.filesTheJobChanged(job!);
    assert.deepEqual([...(files ?? [])].sort(), ["brand-new.txt", "shared.txt"]);

    assert.equal(await overlap.filesTheJobChanged({ id: "x" } as WorkerJob), undefined);
    // Out of the way of the tests below.
    await store.saveJob({ ...job!, status: "completed" });
  });

  it("jobOverlaps names waiting jobs that change the same files and skips the rest", async () => {
    const mine = await waitingJob("job_ov_mine0000000000", "First line\nsecond line");
    const same = await waitingJob("job_ov_same0000000000", "\n  Same files job  \nmore");
    const apart = await waitingJob("job_ov_apart000000000", "Different files");
    const done = await waitingJob("job_ov_done0000000000", "Already done", "completed");
    const missing = await waitingJob("job_ov_missing00000000", "Checkout gone");
    await fs.writeFile(path.join(mine.path, "shared.txt"), "mine\n");
    await fs.writeFile(path.join(mine.path, "other.txt"), "mine\n");
    await fs.writeFile(path.join(same.path, "shared.txt"), "same\n");
    await fs.writeFile(path.join(same.path, "other.txt"), "same\n");
    await fs.writeFile(path.join(apart.path, "unrelated.txt"), "x\n");
    await fs.writeFile(path.join(done.path, "shared.txt"), "done\n");
    await fs.writeFile(path.join(missing.path, "shared.txt"), "gone\n");
    await fs.rm(missing.path, { recursive: true, force: true });

    const found = await overlap.jobOverlaps("job_ov_mine0000000000");
    assert.deepEqual(found, [{ jobId: "job_ov_same0000000000", title: "Same files job", status: "awaiting_review", files: ["other.txt", "shared.txt"] }]);
    assert.deepEqual(await overlap.jobOverlaps("job_ov_apart000000000"), []);
    assert.deepEqual(await overlap.jobOverlaps("job_does_not_exist"), []);
  });

  describe("refreshOverlappingJobs", () => {
    it("brings a clean overlapping job up to date and notes why", async () => {
      const created = await waitingJob("job_ov_clean00000000", "Clean");
      await fs.writeFile(path.join(created.path, "shared.txt"), lines("job first line"));
      await fs.writeFile(path.join(created.path, "extra.txt"), "x\n");
      await land("extra2.txt", "unrelated branch work\n");
      await fs.writeFile(path.join(repo, "shared.txt"), lines("l1", "branch last line"));
      await git(repo, "add", "-A");
      await git(repo, "commit", "-m", "touch shared");
      const head = await git(repo, "rev-parse", "HEAD");

      await overlap.refreshOverlappingJobs(await landed());

      const job = await store.readJob("job_ov_clean00000000");
      assert.equal(job?.baseCommit, head);
      assert.equal(job?.review, undefined);
      assert.equal(await git(created.path, "status", "--porcelain"), "");
      const events = await store.readEvents("job_ov_clean00000000");
      assert.ok(events.some((event) => /Another job landed and changed files this job also changes \(shared\.txt\)\. Bringing this job up to date now\./.test(event.message ?? "")));
    });

    it("records a conflict and leaves the checkout clean", async () => {
      await git(repo, "checkout", "-q", "main");
      const created = await waitingJob("job_ov_conflict0000", "Conflict");
      await fs.writeFile(path.join(created.path, "other.txt"), lines("job version"));
      await fs.writeFile(path.join(repo, "other.txt"), lines("branch version"));
      await git(repo, "add", "-A");
      await git(repo, "commit", "-m", "touch other");
      const head = await git(repo, "rev-parse", "HEAD");

      await overlap.refreshOverlappingJobs(await landed());

      const job = await store.readJob("job_ov_conflict0000");
      assert.deepEqual(job?.mergeConflict?.files, ["other.txt"]);
      assert.equal(job?.mergeConflict?.head, head);
      assert.equal(job?.review?.verdict, "pass");
      assert.equal(await git(created.path, "status", "--porcelain"), "");
      await assert.rejects(git(created.path, "rev-parse", "-q", "--verify", "MERGE_HEAD"));
    });

    it("leaves a job that does not overlap untouched", async () => {
      const created = await waitingJob("job_ov_apart00000000", "Apart");
      const before = await store.readJob("job_ov_apart00000000");
      await fs.writeFile(path.join(created.path, "unrelated-file.txt"), "x\n");
      await fs.writeFile(path.join(repo, "third.txt"), "branch third\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-m", "touch third");

      await overlap.refreshOverlappingJobs(await landed());

      const job = await store.readJob("job_ov_apart00000000");
      assert.equal(job?.baseCommit, before?.baseCommit);
      assert.equal(job?.review?.verdict, "pass");
      assert.equal(job?.mergeConflict, undefined);
    });

    it("leaves a job that is not waiting untouched", async () => {
      const created = await waitingJob("job_ov_running0000000", "Running", "running");
      const before = await store.readJob("job_ov_running0000000");
      await fs.writeFile(path.join(created.path, "third.txt"), "job third\n");
      await fs.writeFile(path.join(repo, "third.txt"), "branch third again\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-m", "touch third again");

      await overlap.refreshOverlappingJobs(await landed());

      const job = await store.readJob("job_ov_running0000000");
      assert.equal(job?.baseCommit, before?.baseCommit);
      assert.equal(job?.mergeConflict, undefined);
      assert.equal(await git(created.path, "status", "--porcelain"), "M third.txt");
    });
  });
});
