import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { ResolveConflictRequestSchema } from "../../../shared/worker-types";

const run = promisify(execFile);

describe("the conflict brief and the route body", () => {
  it("lists the files and the head, and says this is not a new task", async () => {
    const { buildConflictBrief, conflictMessage, hasConflictMarkers } = await import("../review");
    const brief = buildConflictBrief({ targetBranch: "main", head: "abcdef1234567890", files: ["a.ts", "b/c.ts"] });
    assert.match(brief, /not a new task/);
    assert.match(brief, /main has since moved to abcdef12/);
    assert.match(brief, /- a\.ts\n- b\/c\.ts/);
    assert.match(brief, /BOTH/);
    assert.match(brief, /how each file was resolved/);

    assert.equal(
      conflictMessage(["1", "2", "3", "4", "5", "6"]),
      "The newer work conflicts with this job in 1, 2, 3, 4, 5 and 1 more. Resolve the conflict, or run the job again on the new base.",
    );
    assert.equal(hasConflictMarkers("a\n<<<<<<< HEAD\nb\n"), true);
    assert.equal(hasConflictMarkers("a <<<<<<< not at line start\n"), false);
  });

  it("accepts an empty body and rejects anything else", () => {
    assert.equal(ResolveConflictRequestSchema.safeParse({}).success, true);
    assert.equal(ResolveConflictRequestSchema.safeParse({ force: true }).success, false);
    assert.equal(ResolveConflictRequestSchema.safeParse("x").success, false);
  });
});

describe("resolving a merge conflict with a short worker run", () => {
  let ui: string;
  let repo: string;
  let previousUi: string | undefined;
  let review: typeof import("../review");
  let store: typeof import("../job-store");
  let worktrees: typeof import("../worktree");
  /** What the fake worker does in the checkout. */
  let behaviour: (worktree: string) => Promise<string>;
  const briefs: string[] = [];

  const git = async (cwd: string, ...args: string[]) => (await run("git", args, { cwd })).stdout.trim();

  async function waitingJob(id: string, base: string, status = "awaiting_review") {
    const created = await worktrees.createWorktree(repo, id, base);
    await store.saveJob({
      id,
      worker: "mock",
      requestedWorker: "mock",
      resolvedWorker: "mock",
      project: "demo",
      objective: "Do a thing",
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

  async function land(file: string, contents: string) {
    await fs.writeFile(path.join(repo, file), contents);
    await git(repo, "add", "-A");
    await git(repo, "commit", "-m", `land ${file}`);
    return git(repo, "rev-parse", "HEAD");
  }

  async function settled(id: string) {
    for (let wait = 0; wait < 300; wait++) {
      const job = await store.readJob(id);
      if (job && !["queued", "preparing", "running", "validating", "visual_validating"].includes(job.status)) return job;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`${id} never settled`);
  }

  /** A job whose file `shared.txt` conflicts with a newer commit on the branch. */
  async function conflicted(id: string) {
    await git(repo, "checkout", "-q", "main");
    const base = await git(repo, "rev-parse", "HEAD");
    const created = await waitingJob(id, base);
    await fs.writeFile(path.join(created.path, "shared.txt"), "line from the job\n");
    const branchLine = `line from the branch for ${id}\n`;
    const head = await land("shared.txt", branchLine);
    const attempted = await review.updateJobToLatest(id);
    assert.equal(attempted.ok, false);
    return { created, head, branchLine };
  }

  before(async () => {
    ui = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-resolve-ui-"));
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-resolve-repo-"));
    previousUi = process.env.AGENTOS_UI_DIR;
    process.env.AGENTOS_UI_DIR = ui;

    await git(repo, "init", "-b", "main");
    await git(repo, "config", "user.email", "t@localhost");
    await git(repo, "config", "user.name", "T");
    await fs.writeFile(path.join(repo, "shared.txt"), "base\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-m", "first");

    review = await import("../review");
    store = await import("../job-store");
    worktrees = await import("../worktree");

    // The test's own fake: the mock worker cannot edit files, so this one does,
    // the way a real worker would, inside the checkout it is handed.
    const { registerWorker } = await import("../registry");
    const { mockWorker } = await import("../providers/mock-worker");
    registerWorker({
      ...mockWorker,
      simulated: false,
      start: async (_job, context) => {
        briefs.push(context.contextPacket);
        const summary = await behaviour(context.worktreePath!);
        return { summary, changedFiles: [], tests: [] };
      },
    });
  });

  after(async () => {
    if (previousUi === undefined) delete process.env.AGENTOS_UI_DIR;
    else process.env.AGENTOS_UI_DIR = previousUi;
    await fs.rm(ui, { recursive: true, force: true });
    await fs.rm(repo, { recursive: true, force: true });
  });

  it("records the conflict on the job and leaves the checkout as it was", async () => {
    const { created, head } = await conflicted("job_rc_record0000000");
    const job = await store.readJob("job_rc_record0000000");

    assert.equal(job?.mergeConflict?.head, head);
    assert.deepEqual(job?.mergeConflict?.files, ["shared.txt"]);
    assert.equal(job?.review?.verdict, "pass");
    assert.equal(await fs.readFile(path.join(created.path, "shared.txt"), "utf8"), "line from the job\n");
    assert.equal(await git(created.path, "status", "--porcelain"), "");
    const again = await review.updateJobToLatest("job_rc_record0000000");
    assert.match(again.error ?? "", /conflicts with this job in shared\.txt\. Resolve the conflict, or run the job again on the new base\./);
  });

  it("resolves with one worker run, keeps the old review in the history, and checks the result", async () => {
    const { created, head, branchLine } = await conflicted("job_rc_resolve000000");
    behaviour = async (worktree) => {
      const text = await fs.readFile(path.join(worktree, "shared.txt"), "utf8");
      assert.match(text, /<<<<<<< /, "the merge is left in progress with markers for the worker");
      await fs.writeFile(path.join(worktree, "shared.txt"), `${branchLine}line from the job\n`);
      return "Kept both lines in shared.txt.";
    };
    const before = briefs.length;

    const started = await review.resolveJobConflict("job_rc_resolve000000");
    assert.ok(started.ok, started.error ?? "");
    const job = await settled("job_rc_resolve000000");

    assert.equal(briefs.length, before + 1);
    assert.match(briefs[before], /shared\.txt/);
    assert.match(briefs[before], new RegExp(head.slice(0, 8)));
    assert.equal(job.status, "awaiting_review", job.error ?? "");
    assert.equal(job.error, undefined);
    assert.equal(job.baseCommit, head);
    assert.equal(job.mergeConflict, undefined);
    assert.equal(job.review, undefined);
    assert.equal(job.reviewHistory?.length, 1);
    assert.equal(await fs.readFile(path.join(created.path, "shared.txt"), "utf8"), `${branchLine}line from the job\n`);
    await run("git", ["merge-base", "--is-ancestor", head, "HEAD"], { cwd: created.path });
    assert.equal(await git(created.path, "status", "--porcelain"), "");
    // Landing it is a fast-forward of exactly the work that was checked.
    await git(repo, "merge", "--ff-only", created.branch);
  });

  it("puts the job back as it was when the worker leaves conflict markers", async () => {
    const { created, head } = await conflicted("job_rc_markers000000");
    behaviour = async () => "Done, I think.";

    const started = await review.resolveJobConflict("job_rc_markers000000");
    assert.ok(started.ok, started.error ?? "");
    const job = await settled("job_rc_markers000000");

    assert.equal(job.status, "awaiting_review");
    assert.equal(job.error, "The worker could not resolve the conflict in shared.txt. Run the job again on the new base.");
    assert.equal(job.baseCommit !== head, true);
    assert.equal(job.mergeConflict?.head, head);
    // The checkout is the tree the review described, so the review is back and the history untouched.
    assert.equal(job.review?.verdict, "pass");
    assert.equal(job.reviewHistory, undefined);
    assert.equal(await fs.readFile(path.join(created.path, "shared.txt"), "utf8"), "line from the job\n");
    assert.equal(await git(created.path, "status", "--porcelain"), "");
    await assert.rejects(run("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: created.path }));
    await assert.rejects(run("git", ["merge-base", "--is-ancestor", head, "HEAD"], { cwd: created.path }));
  });

  it("puts the job back when the worker run fails outright", async () => {
    const { created } = await conflicted("job_rc_crash00000000");
    behaviour = async () => {
      throw new Error("worker crashed");
    };

    const started = await review.resolveJobConflict("job_rc_crash00000000");
    assert.ok(started.ok, started.error ?? "");
    const job = await settled("job_rc_crash00000000");

    assert.equal(job.status, "awaiting_review");
    assert.match(job.error ?? "", /could not resolve the conflict in shared\.txt\. Run the job again on the new base\. \(worker crashed\)/);
    assert.equal(job.mergeConflict?.files[0], "shared.txt");
    assert.equal(job.review?.verdict, "pass");
    assert.equal(job.reviewHistory, undefined);
    assert.equal(await fs.readFile(path.join(created.path, "shared.txt"), "utf8"), "line from the job\n");
    assert.equal(await git(created.path, "status", "--porcelain"), "");
    await assert.rejects(run("git", ["rev-parse", "-q", "--verify", "MERGE_HEAD"], { cwd: created.path }));
  });

  it("behaves like bringing up to date when the merge is clean or the branch has not moved", async () => {
    await git(repo, "checkout", "-q", "main");
    const base = await git(repo, "rev-parse", "HEAD");
    const created = await waitingJob("job_rc_clean000000000", base);
    await fs.writeFile(path.join(created.path, "feature.txt"), "the reviewed change");
    const latest = await land("sibling.txt", "landed by a sibling");

    const result = await review.resolveJobConflict("job_rc_clean000000000");
    assert.ok(result.ok, result.error ?? "");
    const job = await store.readJob("job_rc_clean000000000");
    assert.equal(job?.baseCommit, latest);
    assert.equal(job?.review, undefined);
    assert.equal(job?.reviewHistory?.length, 1);
    assert.equal(job?.mergeConflict, undefined);

    const again = await review.resolveJobConflict("job_rc_clean000000000");
    assert.equal(again.ok, false);
    assert.match(again.error ?? "", /already on the branch's latest work/);
  });

  it("refuses the wrong status, a missing job and a running job", async () => {
    assert.match((await review.resolveJobConflict("job_rc_nothing000000")).error ?? "", /no such job/);

    const base = await git(repo, "rev-parse", "HEAD");
    await waitingJob("job_rc_done0000000000", base, "completed");
    const done = await review.resolveJobConflict("job_rc_done0000000000");
    assert.equal(done.ok, false);
    assert.match(done.error ?? "", /Only work waiting for review.*completed/);

    await waitingJob("job_rc_busy0000000000", base);
    const { claimExternalRun, releaseExternalRun } = await import("../job-manager");
    claimExternalRun("job_rc_busy0000000000");
    try {
      const busy = await review.resolveJobConflict("job_rc_busy0000000000");
      assert.equal(busy.ok, false);
      assert.match(busy.error ?? "", /still running/);
    } finally {
      releaseExternalRun("job_rc_busy0000000000");
    }
  });
});
