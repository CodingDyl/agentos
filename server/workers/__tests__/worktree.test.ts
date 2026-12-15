import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { after, before, describe, it } from "node:test";
import { changedFiles, commitWorktree, isRepository, projectDirIn, snapshotWorktree } from "../worktree";

/**
 * What a job reports as changed is read from git, and is the list a person
 * reviews. These check it says what actually changed — every file, named.
 */

const run = promisify(execFile);

describe("what git says changed", () => {
  let directory: string;
  let repo: string;

  before(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-worktree-"));
    repo = path.join(directory, "repo");

    await fs.mkdir(repo, { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd: repo });
    await fs.writeFile(path.join(repo, "README.md"), "# Test\n", "utf8");
    await run("git", ["add", "-A"], { cwd: repo });
    await run(
      "git",
      ["-c", "user.email=t@t", "-c", "user.name=T", "commit", "-qm", "init"],
      { cwd: repo },
    );
  });

  after(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  it("names every file in a newly created directory", async () => {
    await fs.mkdir(path.join(repo, "tmp/nested"), { recursive: true });
    await fs.writeFile(path.join(repo, "tmp/one.txt"), "one\n", "utf8");
    await fs.writeFile(path.join(repo, "tmp/nested/two.txt"), "two\n", "utf8");

    const changed = await changedFiles(repo);

    // Git collapses untracked directories by default: a job that wrote two
    // files would otherwise report a single `tmp/`, which is not reviewable.
    assert.deepEqual(changed.sort(), ["tmp/nested/two.txt", "tmp/one.txt"]);
  });

  it("includes files that were edited, not only new ones", async () => {
    await fs.writeFile(path.join(repo, "README.md"), "# Changed\n", "utf8");

    assert.ok((await changedFiles(repo)).includes("README.md"));
  });

  it("reports nothing for a clean checkout", async () => {
    const clean = path.join(directory, "clean");
    await fs.mkdir(clean, { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd: clean });

    assert.deepEqual(await changedFiles(clean), []);
  });

  it("does not mistake a plain directory for a repository", async () => {
    assert.equal(await isRepository(directory), false);
    assert.equal(await isRepository(repo), true);
    assert.equal(await isRepository(path.join(directory, "nope")), false);
  });
});

describe("keeping an unfinished attempt for its retry", () => {
  let directory: string;

  before(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-snapshot-"));
  });

  after(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  async function repoWithCommit(name: string): Promise<string> {
    const repo = path.join(directory, name);
    await fs.mkdir(repo, { recursive: true });
    await run("git", ["init", "-q", "-b", "main", "."], { cwd: repo });
    await fs.writeFile(path.join(repo, "README.md"), "# Test\n", "utf8");
    await run("git", ["add", "-A"], { cwd: repo });
    await run("git", ["-c", "user.email=t@t", "-c", "user.name=T", "commit", "-qm", "init"], { cwd: repo });
    return repo;
  }

  it("commits the work and leaves scratch directories out", async () => {
    const repo = await repoWithCommit("work");
    const before = (await run("git", ["rev-parse", "HEAD"], { cwd: repo })).stdout.trim();
    await fs.writeFile(path.join(repo, "README.md"), "# Half done\n", "utf8");
    await fs.mkdir(path.join(repo, "site/.scratch"), { recursive: true });
    await fs.writeFile(path.join(repo, "site/index.html"), "<h1>Hi</h1>\n", "utf8");
    await fs.writeFile(path.join(repo, "site/.scratch/render.bin"), "x", "utf8");

    const commit = await snapshotWorktree(repo, "keep");

    assert.ok(commit);
    assert.notEqual(commit, before);
    const files = (await run("git", ["show", "--name-only", "--format=", commit], { cwd: repo })).stdout.trim().split("\n");
    assert.deepEqual(files.sort(), ["README.md", "site/index.html"]);
  });

  it("returns the existing commit when there is nothing new to keep", async () => {
    const repo = await repoWithCommit("clean");
    const head = (await run("git", ["rev-parse", "HEAD"], { cwd: repo })).stdout.trim();

    assert.equal(await snapshotWorktree(repo, "keep"), head);
  });
});

describe("where a job's project sits in its checkout", () => {
  it("is the project's subfolder when the repository is a larger one", async () => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-projdir-"));
    try {
      const repo = path.join(directory, "vault");
      await fs.mkdir(path.join(repo, "projects/site"), { recursive: true });
      await run("git", ["init", "-q", "-b", "main", "."], { cwd: repo });
      await fs.writeFile(path.join(repo, "projects/site/package.json"), "{}\n", "utf8");
      await run("git", ["add", "-A"], { cwd: repo });
      await run("git", ["-c", "user.email=t@t", "-c", "user.name=T", "commit", "-qm", "init"], { cwd: repo });

      const checkout = path.join(directory, "checkout");
      await run("git", ["worktree", "add", "-q", "-b", "job", checkout], { cwd: repo });

      assert.equal(await projectDirIn(checkout, path.join(repo, "projects/site")), path.join(checkout, "projects/site"));
      assert.equal(await projectDirIn(checkout, repo), checkout);
      assert.equal(await projectDirIn(checkout, undefined), checkout);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});

describe("a merge left in progress in a checkout", () => {
  let directory: string;

  before(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-stale-merge-"));
  });

  after(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  const git = async (cwd: string, ...args: string[]) => (await run("git", ["-c", "user.email=t@t", "-c", "user.name=T", ...args], { cwd })).stdout.trim();

  /** A checkout with its own commit, stopped mid-merge on a conflict in shared.txt. */
  async function midMerge(name: string): Promise<string> {
    const repo = path.join(directory, name);
    await fs.mkdir(repo, { recursive: true });
    await git(repo, "init", "-q", "-b", "main", ".");
    await fs.writeFile(path.join(repo, "shared.txt"), "base\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "init");
    await git(repo, "checkout", "-q", "-b", "other");
    await fs.writeFile(path.join(repo, "shared.txt"), "other side\n");
    await git(repo, "commit", "-qam", "other");
    await git(repo, "checkout", "-q", "main");
    await fs.writeFile(path.join(repo, "shared.txt"), "job side\n");
    await fs.writeFile(path.join(repo, "own.txt"), "the job's own work\n");
    await git(repo, "add", "-A");
    await git(repo, "commit", "-qm", "job work");
    await assert.rejects(git(repo, "merge", "--no-edit", "other"));
    assert.match(await fs.readFile(path.join(repo, "shared.txt"), "utf8"), /<<<<<<< /);
    return repo;
  }

  async function assertClean(repo: string, tip: string | undefined) {
    assert.ok(tip);
    await assert.rejects(git(repo, "rev-parse", "-q", "--verify", "MERGE_HEAD"));
    assert.doesNotMatch(await git(repo, "show", `${tip}:shared.txt`), /<<<<<<<|>>>>>>>/);
    assert.equal(await fs.readFile(path.join(repo, "shared.txt"), "utf8"), "job side\n");
    assert.equal(await fs.readFile(path.join(repo, "own.txt"), "utf8"), "the job's own work\n");
    assert.equal(await git(repo, "rev-list", "--parents", "-n", "1", tip).then((line) => line.split(" ").length), 2, "not a merge commit");
  }

  it("is abandoned by a commit, never concluded with its markers", async () => {
    const repo = await midMerge("commit");
    await assertClean(repo, await commitWorktree(repo, "later"));
  });

  it("is abandoned by a snapshot, never concluded with its markers", async () => {
    const repo = await midMerge("snapshot");
    await assertClean(repo, await snapshotWorktree(repo, "keep"));
  });
});
