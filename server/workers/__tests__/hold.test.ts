import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import type { WorkerJob, WorkerJobRequest } from "../../../shared/worker-types";

const run = promisify(execFile);

describe("namedFiles", () => {
  let hold: typeof import("../hold");
  before(async () => {
    hold = await import("../hold");
  });

  it("matches a full relative path, ignoring case", () => {
    assert.deepEqual(hold.namedFiles("Please edit SRC/Lib/Thing.ts today", [], ["src/lib/thing.ts", "src/lib/other.ts"]), ["src/lib/thing.ts"]);
  });

  it("matches a base name only as a whole token", () => {
    assert.deepEqual(hold.namedFiles("Fix the job-manager.ts retry", [], ["server/job-manager.ts"]), ["server/job-manager.ts"]);
    assert.deepEqual(hold.namedFiles("Fix the job-manager.ts.bak copy", [], ["server/job-manager.ts"]), []);
    assert.deepEqual(hold.namedFiles("Fix the old-job-manager.ts file", [], ["server/job-manager.ts"]), []);
    assert.deepEqual(hold.namedFiles("Fix job-manager.ts.", [], ["server/job-manager.ts"]), ["server/job-manager.ts"]);
  });

  it("ignores generic and short names", () => {
    const files = ["a/index.ts", "a/types.ts", "a/utils.ts", "a/README.md", "a/package.json", "a/package-lock.json", "a/ab.ts"];
    assert.deepEqual(hold.namedFiles("index.ts types.ts utils.ts README.md package.json package-lock.json ab.ts", [], files), []);
  });

  it("does not count naming one file as naming its folder", () => {
    assert.deepEqual(hold.namedFiles("Change src/lib/agentos/queries.ts", [], ["src/lib/agentos/traction.ts"]), []);
    assert.deepEqual(hold.namedFiles("Touch src/features/agents/components/x.tsx", [], ["src/features/agents/panel.ts"]), []);
  });

  it("counts a folder named as the folder, in each spelling", () => {
    const files = ["src/features/agents/panel.ts"];
    for (const text of [
      "Rework src/features/agents",
      "Rework src/features/agents/ please",
      "Rework src/features/agents/*",
      "Rework src/features/agents/**",
      "Rework src/features/agents.",
      "Rework (src/features/agents), then stop",
      "src/features/agents",
    ]) {
      assert.deepEqual(hold.namedFiles(text, [], files), files, text);
    }
    assert.deepEqual(hold.namedFiles("Rework src/features/agentsx", [], files), []);
    assert.deepEqual(hold.namedFiles("Rework old/src/features/agents", [], files), []);
  });

  it("matches a folder of three or more segments, not a shorter one", () => {
    assert.deepEqual(hold.namedFiles("Rework src/features/agents", [], ["src/features/agents/panel.ts", "src/features/x.ts"]), ["src/features/agents/panel.ts"]);
    assert.deepEqual(hold.namedFiles("Rework src/features", [], ["src/features/x.ts"]), []);
  });

  it("matches a context file", () => {
    assert.deepEqual(hold.namedFiles("Unrelated words", ["src/a/b.ts"], ["SRC/a/b.ts", "src/a/c.ts"]), ["SRC/a/b.ts"]);
  });

  it("normalises context files against the repository", () => {
    assert.deepEqual(hold.normaliseContextFiles(["/repo/src/a.ts", "./b.ts", "../out.ts", " "], "/repo"), ["src/a.ts", "b.ts"]);
  });
});

describe("holding jobs that will clash", () => {
  let ui: string;
  let repo: string;
  let other: string;
  let previousUi: string | undefined;
  let hold: typeof import("../hold");
  let store: typeof import("../job-store");
  let worktrees: typeof import("../worktree");
  let manager: typeof import("../job-manager");

  const git = async (cwd: string, ...args: string[]) =>
    (await run("git", ["-c", "user.email=t@t", "-c", "user.name=T", ...args], { cwd })).stdout.trim();

  async function initRepo(dir: string) {
    await git(dir, "init", "-q", "-b", "main");
    for (const file of ["feature-one.txt", "feature-two.txt", "feature-three.txt", "feature-four.txt", "feature-five.txt", "feature-six.txt", "feature-seven.txt", "feature-eight.txt"]) {
      await fs.writeFile(path.join(dir, file), "one\n");
    }
    await git(dir, "add", "-A");
    await git(dir, "commit", "-qm", "first");
  }

  /** A saved job with a real checkout that changed `file`. */
  async function openJob(id: string, objective: string, file: string, status = "awaiting_review", extra: Partial<WorkerJob> = {}, inRepo = repo) {
    const base = await git(inRepo, "rev-parse", "HEAD");
    const created = await worktrees.createWorktree(inRepo, id, base);
    await fs.writeFile(path.join(created.path, file), `changed by ${id}\n`);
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
      repoPath: inRepo,
      sourceRepoPath: inRepo,
      worktreePath: created.path,
      baseCommit: created.baseRef,
      targetBranch: "main",
      validationCommands: [],
      ...extra,
    } as never);
  }

  async function setStatus(id: string, status: string) {
    const job = await store.readJob(id);
    await store.saveJob({ ...job!, status } as never);
  }

  const request = (objective: string): WorkerJobRequest => ({ worker: "mock", project: "demo", objective, repoPath: repo });

  /** Waits for every job in the store to stop running, so the temporary folders can go. */
  async function settleAll() {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const jobs = await store.listJobs(500);
      if (!jobs.some((job) => manager.isRunning(job.id))) return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  const startedBy = async (objective: string) => (await store.listJobs(500)).filter((job) => job.objective === objective);

  before(async () => {
    ui = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-hold-ui-"));
    repo = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-hold-repo-"));
    other = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-hold-other-"));
    previousUi = process.env.AGENTOS_UI_DIR;
    process.env.AGENTOS_UI_DIR = ui;
    await initRepo(repo);
    await initRepo(other);

    hold = await import("../hold");
    store = await import("../job-store");
    worktrees = await import("../worktree");
    manager = await import("../job-manager");
  });

  after(async () => {
    await settleAll();
    if (previousUi === undefined) delete process.env.AGENTOS_UI_DIR;
    else process.env.AGENTOS_UI_DIR = previousUi;
    await fs.rm(ui, { recursive: true, force: true });
    await fs.rm(repo, { recursive: true, force: true });
    await fs.rm(other, { recursive: true, force: true });
  });

  describe("findClashes", () => {
    it("names open jobs on the same repository that changed a file the text names", async () => {
      await openJob("job_h_clash0000000001", "Waiting job\nmore", "feature-one.txt");
      await openJob("job_h_quiet0000000001", "Quiet", "feature-two.txt");
      await openJob("job_h_done00000000001", "Done", "feature-one.txt", "completed");
      await openJob("job_h_failed000000001", "Failed", "feature-one.txt", "failed");
      await openJob("job_h_otherrepo0000001", "Other repo", "feature-one.txt", "awaiting_review", {}, other);

      const found = await hold.findClashes({ text: "Change feature-one.txt please", repoPath: repo });
      assert.deepEqual(found, [{ jobId: "job_h_clash0000000001", title: "Waiting job", status: "awaiting_review", files: ["feature-one.txt"] }]);

      assert.deepEqual(await hold.findClashes({ text: "Nothing about files", repoPath: repo }), []);
      assert.deepEqual(await hold.findClashes({ text: "feature-one.txt" }), []);
    });

    it("counts a running job and a context file", async () => {
      await openJob("job_h_running000000001", "Running one", "feature-three.txt", "running");
      const found = await hold.findClashes({ text: "Unrelated", contextFiles: [path.join(repo, "feature-three.txt")], repoPath: repo });
      assert.deepEqual(found.map((entry) => entry.jobId), ["job_h_running000000001"]);
    });

    it("never counts the lineage of a retry as in front", async () => {
      await openJob("job_h_first00000000001", "First", "feature-four.txt");
      await openJob("job_h_second0000000001", "Second", "feature-four.txt", "awaiting_review", { retryOf: "job_h_first00000000001" });
      const text = "Change feature-four.txt";
      assert.equal((await hold.findClashes({ text, repoPath: repo })).length, 2);

      const exclude = new Set(["job_h_second0000000001", "job_h_first00000000001"]);
      assert.deepEqual(await hold.findClashes({ text, repoPath: repo, exclude }), []);

      const retried = await hold.holdRetryIfClashing("job_h_second0000000001", {});
      assert.equal(retried, undefined);
    });
  });

  describe("held items", () => {
    it("keeps the stored request off the page's view and survives a broken file", async () => {
      await fs.rm(path.join(ui, "held-jobs.json"), { force: true });
      const held = await hold.holdStartIfClashing(request("Edit feature-one.txt again"));
      assert.ok(held);
      assert.match(held.id, /^held_[a-f0-9]+$/);
      assert.equal(held.kind, "start");
      assert.equal(held.title, "Edit feature-one.txt again");
      assert.equal("request" in held, false);

      const listed = await hold.listHeldJobs();
      assert.deepEqual(listed, [held]);

      await fs.writeFile(path.join(ui, "held-jobs.json"), "{ not json", "utf8");
      assert.deepEqual(await hold.listHeldJobs(), []);
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
    });

    it("holds nothing when nothing clashes", async () => {
      assert.equal(await hold.holdStartIfClashing(request("Edit feature-five.txt")), undefined);
      assert.equal(await hold.holdStartIfClashing({ ...request("Edit feature-one.txt"), repoPath: undefined }), undefined);
    });

    it("holds a retry without touching the job being retried", async () => {
      await openJob("job_h_prev000000000001", "Previous", "feature-five.txt", "failed");
      await openJob("job_h_front00000000001", "In front", "feature-six.txt");
      const held = await hold.holdRetryIfClashing("job_h_prev000000000001", { objective: "Redo with feature-six.txt" });
      assert.ok(held);
      assert.equal(held.kind, "retry");
      assert.deepEqual(held.waitingOn.map((entry) => entry.jobId), ["job_h_front00000000001"]);
      assert.equal((await store.readJob("job_h_prev000000000001"))?.status, "failed");
      assert.equal(await hold.removeHeld(held.id), true);
    });

    it("removes without starting, and starts anyway when asked", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      const removed = await hold.holdStartIfClashing(request("Remove me feature-one.txt"));
      assert.ok(removed);
      assert.equal(await hold.removeHeld(removed.id), true);
      assert.equal(await hold.removeHeld(removed.id), false);
      assert.deepEqual(await startedBy("Remove me feature-one.txt"), []);

      const anyway = await hold.holdStartIfClashing(request("Start me feature-one.txt"));
      assert.ok(anyway);
      const started = await hold.startHeldNow(anyway.id);
      assert.ok(started.job);
      assert.deepEqual(await hold.listHeldJobs(), []);
      assert.equal((await startedBy("Start me feature-one.txt")).length, 1);
      assert.deepEqual(await hold.startHeldNow(anyway.id), { notFound: true });
      await settleAll();
    });

    it("keeps an item and records the reason when it cannot start", async () => {
      const bad = await hold.holdStartIfClashing({ ...request("Bad worker feature-one.txt"), worker: "nobody" as never });
      assert.ok(bad);
      const result = await hold.startHeldNow(bad.id);
      assert.equal(result.job, undefined);
      assert.ok(result.error);
      const [kept] = await hold.listHeldJobs();
      assert.equal(kept?.id, bad.id);
      assert.equal(kept?.error, result.error);
      await hold.removeHeld(bad.id);
    });
  });

  describe("releaseHeldJobs", () => {
    it("releases when the job in front has landed", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await openJob("job_h_rel2000000000001", "Lands second line", "feature-eight.txt");
      const held = await hold.holdStartIfClashing(request("Released one feature-eight.txt"));
      assert.ok(held);

      await setStatus("job_h_rel2000000000001", "completed");
      await hold.releaseHeldJobs("job_h_rel2000000000001");

      assert.deepEqual(await hold.listHeldJobs(), []);
      const started = await startedBy("Released one feature-eight.txt");
      assert.equal(started.length, 1);
      const events = await store.readEvents(started[0]!.id);
      assert.ok(events.some((event) => event.message === "Started now that Lands second line is no longer in front. It was held because both name the same files."));
      await settleAll();
    });

    it("releases when the job in front is rejected", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await fs.writeFile(path.join(repo, "feature-rejected.txt"), "x\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-qm", "rejected file");
      await openJob("job_h_rej1000000000001", "Gets rejected", "feature-rejected.txt");
      const held = await hold.holdStartIfClashing(request("Rejected held feature-rejected.txt"));
      assert.ok(held);

      await setStatus("job_h_rej1000000000001", "rejected");
      await hold.releaseHeldJobs("job_h_rej1000000000001");

      assert.deepEqual(await hold.listHeldJobs(), []);
      const started = await startedBy("Rejected held feature-rejected.txt");
      assert.equal(started.length, 1);
      const events = await store.readEvents(started[0]!.id);
      assert.ok(events.some((event) => /^Started now that Gets rejected is no longer in front\./.test(event.message ?? "")));
      await settleAll();
    });

    it("releases when a retry of the job in front lands (lineage)", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await fs.writeFile(path.join(repo, "feature-lineage.txt"), "x\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-qm", "lineage file");
      await openJob("job_h_lin1000000000001", "Original in front", "feature-lineage.txt");
      const held = await hold.holdStartIfClashing(request("Lineage held feature-lineage.txt"));
      assert.ok(held);

      await openJob("job_h_lin2000000000001", "Retry of original", "feature-lineage.txt", "completed", { retryOf: "job_h_lin1000000000001" });
      await hold.releaseHeldJobs("job_h_lin2000000000001");

      assert.deepEqual(await hold.listHeldJobs(), []);
      assert.equal((await startedBy("Lineage held feature-lineage.txt")).length, 1);
      await settleAll();
    });

    it("does not release when a job in front failed", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await fs.writeFile(path.join(repo, "feature-failing.txt"), "x\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-qm", "failing file");
      await openJob("job_h_fail000000000001", "Will fail", "feature-failing.txt");
      const held = await hold.holdStartIfClashing(request("Failing held feature-failing.txt"));
      assert.ok(held);

      await setStatus("job_h_fail000000000001", "failed");
      await openJob("job_h_unrel00000000001", "Unrelated landing", "feature-two.txt", "completed");
      await hold.releaseHeldJobs("job_h_unrel00000000001");

      const [still] = await hold.listHeldJobs();
      assert.equal(still?.id, held.id);
      assert.deepEqual(still?.waitingOn.map((entry) => entry.jobId), ["job_h_fail000000000001"]);
      assert.equal((await startedBy("Failing held feature-failing.txt")).length, 0);
      await hold.removeHeld(held.id);
    });

    it("keeps holding when a new clash has appeared", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await fs.writeFile(path.join(repo, "feature-again.txt"), "x\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-qm", "again file");
      await openJob("job_h_new1000000000001", "Front one", "feature-again.txt");
      const held = await hold.holdStartIfClashing(request("Re-held feature-again.txt"));
      assert.ok(held);
      await openJob("job_h_new2000000000001", "Came later", "feature-again.txt");

      await setStatus("job_h_new1000000000001", "completed");
      await hold.releaseHeldJobs("job_h_new1000000000001");

      const [still] = await hold.listHeldJobs();
      assert.equal(still?.id, held.id);
      assert.deepEqual(still?.waitingOn.map((entry) => entry.jobId), ["job_h_new2000000000001"]);
      assert.equal((await startedBy("Re-held feature-again.txt")).length, 0);
      await hold.removeHeld(held.id);
    });

    it("never starts a held job twice when two landings come together", async () => {
      await fs.writeFile(path.join(ui, "held-jobs.json"), "[]", "utf8");
      await fs.writeFile(path.join(repo, "feature-double.txt"), "x\n");
      await git(repo, "add", "-A");
      await git(repo, "commit", "-qm", "double file");
      await openJob("job_h_dbl1000000000001", "Double front", "feature-double.txt");
      const held = await hold.holdStartIfClashing(request("Double held feature-double.txt"));
      assert.ok(held);

      await setStatus("job_h_dbl1000000000001", "completed");
      await Promise.all([hold.releaseHeldJobs("job_h_dbl1000000000001"), hold.releaseHeldJobs("job_h_dbl1000000000001")]);

      assert.equal((await startedBy("Double held feature-double.txt")).length, 1);
      assert.deepEqual(await hold.listHeldJobs(), []);
      await settleAll();
    });
  });
});
