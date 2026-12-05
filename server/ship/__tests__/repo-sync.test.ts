import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { getGitStatus, pullChanges } from "../repo-sync";

async function runGit(args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const git = spawn("git", args, { cwd, stdio: "pipe" });
    git.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Git command failed: ${args.join(" ")}`));
    });
  });
}

describe("Git Operations", () => {
  let testDir: string;

  before(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), "git-test-"));
    
    await runGit(["init"], testDir);
    await runGit(["config", "user.name", "Test User"], testDir);
    await runGit(["config", "user.email", "test@example.com"], testDir);
    
    await fs.writeFile(path.join(testDir, "README.md"), "# Test Repo\n");
    await runGit(["add", "README.md"], testDir);
    await runGit(["commit", "-m", "Initial commit"], testDir);
  });

  after(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe("getGitStatus", () => {
    it("should return clean status for clean repo", async () => {
      const status = await getGitStatus(testDir);
      
      assert.ok(status.branch);
      assert.equal(status.files.length, 0);
      assert.equal(status.clean, true);
    });

    it("should detect untracked files", async () => {
      await fs.writeFile(path.join(testDir, "untracked.txt"), "content");
      
      const status = await getGitStatus(testDir);
      
      assert.equal(status.clean, false);
      const untracked = status.files.find(f => f.path === "untracked.txt");
      assert.ok(untracked);
      assert.equal(untracked.status, "untracked");
      assert.equal(untracked.staged, false);
      
      await fs.unlink(path.join(testDir, "untracked.txt"));
    });

    it("should detect modified files", async () => {
      await fs.writeFile(path.join(testDir, "README.md"), "# Modified\n");
      
      const status = await getGitStatus(testDir);
      
      const modified = status.files.find(f => f.path === "README.md");
      assert.ok(modified);
      assert.equal(modified.status, "modified");
      assert.equal(modified.staged, false);
      
      await runGit(["checkout", "README.md"], testDir);
    });

    it("should detect staged files", async () => {
      await fs.writeFile(path.join(testDir, "README.md"), "# Staged\n");
      await runGit(["add", "README.md"], testDir);
      
      const status = await getGitStatus(testDir);
      
      const staged = status.files.find(f => f.path === "README.md" && f.staged);
      assert.ok(staged);
      assert.equal(staged.status, "modified");
      assert.equal(staged.staged, true);
      
      await runGit(["reset", "HEAD", "README.md"], testDir);
      await runGit(["checkout", "README.md"], testDir);
    });

    it("should detect added files", async () => {
      await fs.writeFile(path.join(testDir, "new-file.txt"), "content");
      await runGit(["add", "new-file.txt"], testDir);
      
      const status = await getGitStatus(testDir);
      
      const added = status.files.find(f => f.path === "new-file.txt");
      assert.ok(added);
      assert.equal(added.status, "added");
      assert.equal(added.staged, true);
      
      await runGit(["reset", "HEAD", "new-file.txt"], testDir);
      await fs.unlink(path.join(testDir, "new-file.txt"));
    });
  });

  describe("pullChanges", () => {
    it("should refuse pull with dirty working tree", async () => {
      await fs.writeFile(path.join(testDir, "dirty.txt"), "uncommitted");

      const result = await pullChanges(testDir);

      assert.equal(result.success, false);
      assert.ok(result.message.includes("uncommitted changes"));

      await fs.unlink(path.join(testDir, "dirty.txt"));
    });
  });
});
