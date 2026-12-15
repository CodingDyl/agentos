import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-rebuild-storyboard-"));
process.env.AGENTOS_UI_DIR = path.join(root, "ui");

const store = await import("../store");
const { advance, STAGE_HANDLERS } = await import("../runner");
const stages = await import("../stages");
const prompts = await import("../prompts");
const { pickWorker } = await import("../workers");
const { createWorktree } = await import("../../workers/worktree");
const { createJobId } = await import("../../workers/job-store");
type RunnerDeps = import("../runner").RunnerDeps;
type StageDeps = import("../stages").StageDeps;
type WorkerJob = import("../../../shared/worker-types").WorkerJob;
type RebuildStageId = import("../../../shared/website-rebuild-types").RebuildStageId;

let caseNumber = 0;
const vault = new Map<string, string>();
const jobs: { worker: string; objective: string; validation: string[]; roots?: string[] }[] = [];
let skipFiles = new Set<string>();
/** Never reset, so a job done again writes something new, as a real worker does. */
let jobNumber = 0;

beforeEach(() => {
  store.closeRebuildDatabase();
  caseNumber += 1;
  process.env.AGENTOS_UI_DIR = fs.mkdtempSync(path.join(root, `ui-${caseNumber}-`));
  process.env.AGENTOS_CLIENT_SITES_DIR = fs.mkdtempSync(path.join(root, `clients-${caseNumber}-`));
  vault.clear();
  jobs.length = 0;
  skipFiles = new Set();
});
after(() => {
  store.closeRebuildDatabase();
  stages.stageDeps.current = stages.defaultStageDeps;
  fs.rmSync(root, { recursive: true, force: true });
});

const runnerDeps: RunnerDeps = {
  ensureWorkspace: async () => ({ slug: "total-electric", reused: false }),
  capture: async (url) => ({
    pages: [{ url, title: "Total Electric", headings: [{ level: 1, text: "Electricians" }], navigation: [], ctas: [], forms: [], images: 0, imagesWithoutAlt: 0, text: "We fix wiring in Cape Town.", internalLinks: [] }],
    manifest: { startUrl: url, capturedAt: "2026-10-05T09:00:00.000Z", robots: "obeyed", captured: [url], skipped: [], failed: [] },
  }),
  writeDocument: async (relativePath, markdown) => {
    vault.set(relativePath, markdown);
  },
  writeBinary: async () => undefined,
};

function filesFor(objective: string): Record<string, string> {
  if (objective.startsWith("Design three low-fidelity storyboards")) {
    return Object.fromEntries(
      ["a", "b", "c"].flatMap((letter) => [
        [`design/storyboards/board-${letter}/storyboard.html`, `<main><h1>Board ${letter}</h1></main>`],
        [`design/storyboards/board-${letter}/board.md`, `# Board ${letter}\n\n## Message\nTrusted.\n`],
      ]),
    ) as Record<string, string>;
  }
  if (objective.startsWith("Research")) return { "research/total_electric_five_key_areas_improvement.md": "# Research" };
  if (objective.startsWith("Write the creative strategy")) return { "design/STRATEGY.md": `# Strategy ${jobNumber}\n` };
  const designing = /^Design (concept-[abc]) /.exec(objective)?.[1];
  if (designing) return { [`design/${designing}/DESIGN.md`]: `# ${designing} ${jobNumber}`, [`design/${designing}/hero.html`]: "<main><h1>Hi</h1></main>" };
  if (objective.startsWith("Build ") && !objective.startsWith("Build the software")) return { "package.json": "{}", "sitemap.json": '["/"]' };
  if (objective.startsWith("Add the working") || objective.startsWith("Build the software")) {
    return { "docs/total_electric_functionality_test_report.md": "| Feature | Mode | Status |\n|---|---|---|\n| R1 | Demo | Pass |", "docs/SOFTWARE-SPEC.md": "# Spec\n1. R1" };
  }
  if (objective.startsWith("Review")) return { [/reviews\/[a-z]+-r\d+\.md/.exec(objective)?.[0] ?? "reviews/x.md"]: "Verdict: Ready" };
  return {};
}

function fakeDeps(): StageDeps {
  const health = { health: async (id: string) => ({ available: id === "claude-code" || id === "hermes-worker", name: id }), start: async () => ({ error: "unused" }), read: async () => undefined, sleep: async () => undefined };
  return {
    ...stages.defaultStageDeps,
    readVaultFile: async (relativePath) => vault.get(relativePath),
    pickWorker: (candidates) => pickWorker(candidates, health as never),
    runJob: async (buildRequest, candidates, _existing, watch) => {
      const picked = await pickWorker(candidates, health as never);
      const request = buildRequest(picked);
      const id = createJobId();
      jobNumber += 1;
      jobs.push({ worker: picked.id, objective: request.objective, validation: request.validationCommands ?? [], roots: request.claudeReadOnlyRoots });
      watch.onStarted(id);
      const job: WorkerJob = { ...request, worker: picked.id, id, status: "awaiting_review", resolvedWorker: picked.id, createdAt: new Date().toISOString() };
      if (!request.repoPath) return { job, worker: picked };
      const worktree = await createWorktree(request.repoPath, id);
      for (const [file, contents] of Object.entries(filesFor(request.objective))) {
        if (skipFiles.has(file)) continue;
        fs.mkdirSync(path.dirname(path.join(worktree.path, file)), { recursive: true });
        fs.writeFileSync(path.join(worktree.path, file), contents);
      }
      return { job: { ...job, worktreePath: worktree.path, workerBranch: worktree.branch, sourceRepoPath: request.repoPath, result: { summary: "done", tests: [] } }, worker: picked };
    },
    hermes: async () => "## Analysis",
    screenshot: async (targets, outputDir) => {
      fs.mkdirSync(outputDir, { recursive: true });
      return targets.flatMap(({ name }) =>
        (["desktop", "mobile"] as const).map((viewport) => {
          const file = path.join(outputDir, `${name}-${viewport}.png`);
          fs.writeFileSync(file, "png");
          return { name, viewport, file };
        }),
      );
    },
    serveNext: async () => ({ url: "http://127.0.0.1:9", stop: () => undefined }),
    fontKit: async (families) => ({ files: {}, css: families.map((family) => `/* ${family} */`).join("\n"), missing: [] }),
    motionKit: async () => ({ "design/kit/motion/gsap.min.js": Buffer.from("// gsap") }),
    captureReferences: async () => [],
    auditConcepts: async () => [],
    renderArt: async () => ({ files: {}, spent: 0, ledger: "", notes: [] }),
    auditInteractions: async () => [],
    readDesignTemplate: async () => "# Template\n",
    linkWorkspaceRepo: async () => false,
    today: () => "2026-10-05",
  };
}

const base = { company: "Total Electric", websiteUrl: "https://total-electric.example", targetMarket: "Homeowners", location: "Cape Town", conversionGoal: "Book a call-out", designTemplate: "DESIGN.md", skillVersion: "1.9.0" };
const newRun = (extra: Partial<Parameters<typeof store.createOrReuseRun>[0]> = {}) => store.createOrReuseRun({ prospectId: `p-${caseNumber}`, ...base, requiredFunctions: ["contact_form"], ...extra }).run;
const status = (runId: string, stage: RebuildStageId) => store.readRun(runId).stages.find((entry) => entry.id === stage);
const git = (repo: string, ...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const storyboardJob = () => jobs.find((job) => job.objective.startsWith("Design three low-fidelity storyboards"));

describe("the storyboard stage", () => {
  it("draws three boards in one job, photographs them, tags the revision and stops for a choice", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    await advance(run.id, STAGE_HANDLERS, runnerDeps);

    assert.equal(status(run.id, "storyboard")?.status, "awaiting_approval", status(run.id, "storyboard")?.blocker ?? "");
    assert.equal(jobs.filter((job) => job.objective.startsWith("Design three low-fidelity")).length, 1);
    const brief = storyboardJob()?.objective ?? "";
    assert.match(brief, /Book a call-out/);
    assert.match(brief, /board-a, Shortest path/);
    assert.match(brief, /board-b, Proof first/);
    assert.match(brief, /board-c, Guided/);
    assert.match(brief, /grayscale only, system fonts only/);
    assert.match(brief, /Taste references/);
    assert.doesNotMatch(brief, /admin screens/, "a plain website gets no admin sketches");
    assert.ok(storyboardJob()?.validation[0].includes("design/storyboards/board-c/board.md"));
    assert.equal(status(run.id, "hero")?.status, "not_started", "the hero waits for the choice");

    const repo = store.readRun(run.id).repoPath ?? "";
    assert.match(git(repo, "tag", "--list"), /rebuild\/storyboard-r1/);
    const images = store.readRun(run.id).artifacts.filter((artifact) => artifact.stage === "storyboard" && artifact.media === "image").map((artifact) => artifact.title);
    assert.deepEqual(images.sort(), ["board-a (desktop)", "board-a (mobile)", "board-b (desktop)", "board-b (mobile)", "board-c (desktop)", "board-c (mobile)"]);
    assert.ok(store.readRun(run.id).artifacts.some((artifact) => artifact.title === "board-b board.md"));
    assert.throws(() => store.decide(run.id, "storyboard", 1, "approved"), /Choose which storyboard/);
  });

  it("blocks naming the file when a board is missing", async () => {
    skipFiles = new Set(["design/storyboards/board-b/board.md"]);
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.equal(status(run.id, "storyboard")?.status, "blocked");
    assert.match(status(run.id, "storyboard")?.blocker ?? "", /design\/storyboards\/board-b\/board\.md/);
  });

  it("sketches the admin and the hand-off in crm mode", async () => {
    stages.stageDeps.current = fakeDeps();
    const crm = newRun({ buildMode: "website_crm", requiredFunctions: ["crm"] });
    await advance(crm.id, STAGE_HANDLERS, runnerDeps);
    assert.match(storyboardJob()?.objective ?? "", /key admin screens[\s\S]*the hand-off/);
  });

  it("carries the software brief in software mode", async () => {
    stages.stageDeps.current = fakeDeps();
    const software = store.createOrReuseRun({ prospectId: `s-${caseNumber}`, ...base, requiredFunctions: [], buildMode: "software", softwareBrief: "A fleet app: drivers log jobs, managers approve them." }).run;
    await advance(software.id, STAGE_HANDLERS, runnerDeps);
    assert.match(storyboardJob()?.objective ?? "", /<<<SOFTWARE_BRIEF\nA fleet app: drivers log jobs, managers approve them\.\nSOFTWARE_BRIEF>>>/);
  });

  it("grants the skill folders read-only, within the four-folder limit, and lists them in the brief", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    const job = storyboardJob();
    assert.ok(job?.roots && job.roots.length > 0 && job.roots.length <= 3, `roots: ${job?.roots}`);
    assert.match(job?.objective ?? "", /skills\/website-build-practices\/SKILL\.md: the checklist for this stage/);
    assert.ok(job.objective.indexOf("website-build-practices/SKILL.md") < job.objective.indexOf("website-design-direction/SKILL.md"), "the practices come first");
    assert.ok(job.roots.some((dir) => fs.existsSync(path.join(dir, "website-build-practices")) || path.basename(dir) === "website-build-practices"));
  });
});

describe("after the storyboard is approved", () => {
  it("makes the hero hero-only and the same story in all three, and the build follows the board", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "storyboard", 1, "approved", undefined, "board-b");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.equal(status(run.id, "hero")?.status, "awaiting_approval", status(run.id, "hero")?.blocker ?? "");

    const strategy = jobs.find((job) => job.objective.startsWith("Write the creative strategy"));
    const concept = jobs.find((job) => job.objective.startsWith("Design concept-a"));
    for (const brief of [strategy?.objective ?? "", concept?.objective ?? ""]) {
      assert.match(brief, /design\/storyboards\/board-b\/board\.md/);
      assert.doesNotMatch(brief, /board-a\/board\.md/);
      assert.match(brief, /outrank the composition's stock references/);
    }
    assert.match(concept?.objective ?? "", /the navigation and the hero, nothing below it/);
    assert.match(concept?.objective ?? "", /no further sections, no footer/);
    assert.doesNotMatch(concept?.objective ?? "", /one finished, working page/);
    assert.match(concept?.validation[0] ?? "", /! grep -qi '<footer' design\/concept-a\/hero\.html/);
    assert.ok((concept?.roots ?? []).length <= 3);

    store.decide(run.id, "hero", 1, "approved", undefined, "concept-b");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    const build = jobs.find((job) => job.objective.startsWith("Build "));
    assert.match(build?.objective ?? "", /design\/storyboards\/board-b\/board\.md/);
    assert.match(build?.objective ?? "", /storyboard's sitemap/);
    assert.match(build?.objective ?? "", /Skills you can read/);
    assert.ok((build?.roots ?? []).length > 0);
  });

  it("redoes work left by a half-finished old hero, so every concept follows the new storyboard", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    store.rebuildDatabase().prepare("DELETE FROM stages WHERE run_id = ? AND stage = 'storyboard'").run(run.id);
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "hero", 1, "changes_requested", "The goal is a free quote");
    // Concept A of revision 2 was finished before AgentOS stopped.
    const repo = store.readRun(run.id).repoPath ?? "";
    fs.writeFileSync(path.join(repo, "design/.done/concept-a-r2"), "Codex\n");
    git(repo, "add", "design/.done/concept-a-r2");
    git(repo, "commit", "-m", "concept-a done");

    store.updatePlan(run.id, { buildMode: "website_crm", requiredFunctions: ["quotes", "booking"], referenceAssetIds: [], startStoryboards: true });
    jobs.length = 0;
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.match(storyboardJob()?.objective ?? "", /The goal is a free quote/, "the note on the old hero shapes the boards");
    store.decide(run.id, "storyboard", 1, "approved", undefined, "board-a");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.equal(status(run.id, "hero")?.status, "awaiting_approval", status(run.id, "hero")?.blocker ?? "");
    for (const start of ["Write the creative strategy", "Design concept-a", "Design concept-b", "Design concept-c"]) {
      assert.match(jobs.find((job) => job.objective.startsWith(start))?.objective ?? "", /approved storyboard board-a/, start);
    }
  });

  it("still works on a run from before storyboards: no board is mentioned", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun();
    store.rebuildDatabase().prepare("DELETE FROM stages WHERE run_id = ? AND stage = 'storyboard'").run(run.id);
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.equal(status(run.id, "hero")?.status, "awaiting_approval");
    assert.ok(!jobs.some((job) => job.objective.includes("design/storyboards")));
    assert.match(jobs.find((job) => job.objective.startsWith("Design concept-a"))?.objective ?? "", /nothing below it/);
  });
});

describe("build modes in the functions stage", () => {
  it("software mode runs with no ticked features, quotes the brief, needs the spec and files it as an artifact", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = store.createOrReuseRun({ prospectId: `sw-${caseNumber}`, ...base, requiredFunctions: [], buildMode: "software", softwareBrief: "Drivers log jobs.\nManagers approve." }).run;
    store.rebuildDatabase().prepare("DELETE FROM stages WHERE run_id = ? AND stage = 'storyboard'").run(run.id);
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "hero", 1, "approved", undefined, "concept-a");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "build", 1, "approved");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);

    assert.equal(status(run.id, "functions")?.status, "awaiting_approval", status(run.id, "functions")?.blocker ?? "");
    const job = jobs.find((entry) => entry.objective.startsWith("Build the software"));
    assert.ok(job, "the functions job ran with no features");
    assert.match(job.objective, /<<<SOFTWARE_BRIEF\nDrivers log jobs\.\nManagers approve\.\nSOFTWARE_BRIEF>>>/);
    assert.match(job.objective, /First write docs\/SOFTWARE-SPEC\.md/);
    assert.match(job.objective, /Admin portal/);
    assert.ok(job.validation.includes("test -s docs/SOFTWARE-SPEC.md"));
    assert.ok(store.readRun(run.id).artifacts.some((artifact) => artifact.stage === "functions" && artifact.title === "Software spec"));
    assert.doesNotMatch(store.readRun(run.id).revisions.find((revision) => revision.stage === "functions")?.summary ?? "", /No features were requested/);
  });

  it("a plain website with no features still takes the early exit", async () => {
    stages.stageDeps.current = fakeDeps();
    const run = newRun({ requiredFunctions: [] });
    store.rebuildDatabase().prepare("DELETE FROM stages WHERE run_id = ? AND stage = 'storyboard'").run(run.id);
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "hero", 1, "approved", undefined, "concept-a");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    store.decide(run.id, "build", 1, "approved");
    await advance(run.id, STAGE_HANDLERS, runnerDeps);
    assert.ok(!jobs.some((entry) => entry.objective.startsWith("Build the software") || entry.objective.startsWith("Add the working")));
    assert.match(store.readRun(run.id).revisions.find((revision) => revision.stage === "functions")?.summary ?? "", /No features were requested/);
  });

  it("writes the crm and quotes instructions, and the booking text per mode", () => {
    const crm = newRun({ buildMode: "website_crm", requiredFunctions: ["crm", "quotes", "booking"] });
    const brief = prompts.functionsBrief(crm);
    assert.match(brief, /one shared \/admin portal/);
    assert.match(brief, /supabase\/migrations/);
    assert.match(brief, /Supabase Auth/);
    assert.match(brief, /Production without those variables fails closed/);
    assert.match(brief, /- CRM: customers with a name/);
    assert.match(brief, /VAT at 15% and the ZAR totals are computed on the server only/);
    assert.match(brief, /draft, sent, accepted and declined/);
    assert.match(brief, /\/quote\/\[token\]/);
    assert.match(brief, /Bookings, backed by the admin portal/);
    assert.match(brief, /confirms or cancels/);
    assert.doesNotMatch(brief, /Do not build a production booking engine/);
    assert.match(brief, /\| Admin portal and database \|/);

    const plain = newRun({ prospectId: `plain-${caseNumber}`, requiredFunctions: ["booking"] } as never);
    const plainBrief = prompts.functionsBrief(plain);
    assert.match(plainBrief, /Do not build a production booking engine/);
    assert.doesNotMatch(plainBrief, /Admin portal \(one shared/);
    assert.deepEqual(prompts.LIVE_ENV.crm, prompts.LIVE_ENV.quotes);
    assert.ok(prompts.LIVE_ENV.crm.includes("SUPABASE_SERVICE_ROLE_KEY"));
  });
});
