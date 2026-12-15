import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { resolveSkillFolders, skillsForStage } from "../skill-set";

function makeRoots() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skill-set-")));
  const agentosSkills = path.join(base, "agentos");
  const claudeSkills = path.join(base, "claude");
  fs.mkdirSync(agentosSkills);
  const agentsSkills = path.join(base, "agents");
  fs.mkdirSync(claudeSkills);
  fs.mkdirSync(agentsSkills);
  return { base, roots: { agentosSkills, claudeSkills, agentsSkills } };
}

describe("skillsForStage", () => {
  it("always includes the build practices and puts design direction first where it applies", () => {
    for (const stage of ["storyboard", "hero", "build", "functions", "preview"] as const) {
      assert.ok(skillsForStage(stage, "website").includes("website-build-practices"), stage);
    }
    assert.equal(skillsForStage("hero", "website")[0], "website-design-direction");
    assert.ok(!skillsForStage("functions", "website").includes("website-design-direction"));
  });

  it("adds API and Postgres skills only for functions in crm and software modes", () => {
    assert.ok(!skillsForStage("functions", "website").includes("api-design-principles"));
    for (const mode of ["website_crm", "software"] as const) {
      const ids = skillsForStage("functions", mode);
      assert.ok(ids.includes("api-design-principles") && ids.includes("supabase-postgres-best-practices"));
      assert.ok(!skillsForStage("hero", mode).includes("api-design-principles"));
    }
  });

  it("gives the storyboard no UI craft skills and has no duplicates", () => {
    assert.ok(!skillsForStage("storyboard", "website").includes("impeccable"));
    const ids = skillsForStage("build", "website_crm");
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("resolveSkillFolders", () => {
  it("prefers AgentOS skills, falls back to the Claude folder and reports missing ones", () => {
    const { base, roots } = makeRoots();
    fs.mkdirSync(path.join(roots.agentosSkills, "both"));
    fs.mkdirSync(path.join(roots.claudeSkills, "both"));
    fs.mkdirSync(path.join(roots.claudeSkills, "only-claude"));
    const result = resolveSkillFolders(["both", "only-claude", "nope", "both"], roots);
    assert.deepEqual(result.folders, [path.join(roots.agentosSkills, "both"), path.join(roots.claudeSkills, "only-claude")]);
    assert.deepEqual(result.missing, ["nope"]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("rejects traversal ids, files and symlinks that leave the root", () => {
    const { base, roots } = makeRoots();
    fs.mkdirSync(path.join(base, "outside"));
    fs.symlinkSync(path.join(base, "outside"), path.join(roots.claudeSkills, "escape"));
    fs.writeFileSync(path.join(roots.claudeSkills, "afile"), "x");
    const result = resolveSkillFolders(["../outside", "escape", "afile", "a/b", ""], roots);
    assert.deepEqual(result.folders, []);
    assert.equal(result.missing.length, 5);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("follows a Claude skill that links to the installer's folder", () => {
    const { base, roots } = makeRoots();
    fs.mkdirSync(path.join(roots.agentsSkills, "impeccable"));
    fs.symlinkSync(path.join(roots.agentsSkills, "impeccable"), path.join(roots.claudeSkills, "impeccable"));
    assert.deepEqual(resolveSkillFolders(["impeccable"], roots), { folders: [path.join(roots.agentsSkills, "impeccable")], missing: [] });
    fs.rmSync(base, { recursive: true, force: true });
  });

  it("does not throw when a root is missing", () => {
    const result = resolveSkillFolders(["x"], { agentosSkills: "/nonexistent/a", claudeSkills: "/nonexistent/b", agentsSkills: "/nonexistent/c" });
    assert.deepEqual(result, { folders: [], missing: ["x"] });
  });

  it("finds the bundled build practices skill in the real AgentOS folder", () => {
    const result = resolveSkillFolders(["website-build-practices", "website-design-direction"], {
      claudeSkills: "/nonexistent",
      agentsSkills: "/nonexistent",
      agentosSkills: path.resolve(import.meta.dirname, "../../../skills"),
    });
    assert.deepEqual(result.missing, []);
  });
});
