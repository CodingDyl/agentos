import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_WORKER_PLAN,
  BASELINE_STAGE,
  GATED_STAGES,
  HERO_CONCEPTS,
  STORYBOARD_IDS,
  BUILD_MODE_LABEL,
  RebuildPlanInputSchema,
  type RebuildPlanInput,
  BuildModeSchema,
  REBUILD_SKILL_ID,
  BrandKitSchema,
  MAX_BRAND_ASSETS,
  RebuildWorkerPlanSchema,
  STAGE_ORDER,
  companyFileSlug,
  type BrandAsset,
  type BrandKit,
  type BrandKitEdit,
  type PageNote,
  type PageNotesByRoute,
  type RebuildArtifact,
  type RebuildDecision,
  type RebuildDesignConcept,
  type RebuildEvent,
  type BuildMode,
  type RebuildFunction,
  type RebuildRevision,
  type RebuildRun,
  type RebuildRunSummary,
  type RebuildStage,
  type RebuildStageId,
  type RebuildStageStatus,
  type RebuildWorkerPlan,
  type ReviewVerdict,
} from "../../shared/website-rebuild-types";
import { uiStateDir } from "../agentos/session-store";
import { DIRECTION_BY_ID } from "./design-directions";
import { COMPOSITION_BY_ID, MOTION_BY_ID, NAV_BY_ID } from "./compositions";
import { WorkerIdSchema } from "../../shared/worker-ids";

/**
 * Website rebuild runs, kept in their own `website-rebuild.db`.
 *
 * Everything a run needs to survive a refresh or a restart is here: each
 * stage's status, the revisions of each deliverable, every approval and
 * change request (always against one revision), and a progress log. The
 * reports themselves live in the workspace, as documents.
 *
 * Two guarantees are enforced here rather than in the page:
 * - A stage runs under a lease, so two workers cannot advance it at once.
 * - A stage cannot start until every earlier gated stage has its *latest*
 *   revision approved.
 */

export class RebuildError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = "RebuildError";
  }
}

let opened: { file: string; db: DatabaseSync } | undefined;

const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE IF NOT EXISTS runs (
    id                 TEXT PRIMARY KEY,
    prospect_id        TEXT NOT NULL UNIQUE,
    company            TEXT NOT NULL,
    company_slug       TEXT NOT NULL,
    website_url        TEXT NOT NULL,
    target_market      TEXT NOT NULL,
    location           TEXT NOT NULL,
    conversion_goal    TEXT NOT NULL,
    required_functions TEXT NOT NULL,
    design_template    TEXT NOT NULL,
    worker_plan        TEXT NOT NULL,
    skill_id           TEXT NOT NULL,
    skill_version      TEXT NOT NULL,
    workspace_slug     TEXT,
    preview_url        TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stages (
    run_id            TEXT NOT NULL,
    stage             TEXT NOT NULL,
    status            TEXT NOT NULL,
    activity          TEXT,
    blocker           TEXT,
    attempts          INTEGER NOT NULL DEFAULT 0,
    revision          INTEGER NOT NULL DEFAULT 0,
    approved_revision INTEGER,
    started_at        TEXT,
    finished_at       TEXT,
    lease_owner       TEXT,
    lease_until       INTEGER,
    PRIMARY KEY (run_id, stage)
  );

  CREATE TABLE IF NOT EXISTS artifacts (
    id         TEXT PRIMARY KEY,
    run_id     TEXT NOT NULL,
    stage      TEXT NOT NULL,
    title      TEXT NOT NULL,
    path       TEXT NOT NULL,
    href       TEXT NOT NULL,
    revision   INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (run_id, path)
  );

  CREATE TABLE IF NOT EXISTS revisions (
    run_id       TEXT NOT NULL,
    stage        TEXT NOT NULL,
    revision     INTEGER NOT NULL,
    summary      TEXT NOT NULL,
    artifact_ids TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (run_id, stage, revision)
  );

  CREATE TABLE IF NOT EXISTS decisions (
    id       TEXT PRIMARY KEY,
    run_id   TEXT NOT NULL,
    stage    TEXT NOT NULL,
    revision INTEGER NOT NULL,
    decision TEXT NOT NULL,
    note     TEXT,
    at       TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id  TEXT NOT NULL,
    stage   TEXT,
    at      TEXT NOT NULL,
    level   TEXT NOT NULL,
    message TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_events_run ON events(run_id, id);
  `,
  `
  ALTER TABLE runs ADD COLUMN repo_path TEXT;
  ALTER TABLE runs ADD COLUMN hero_choice TEXT;
  ALTER TABLE stages ADD COLUMN job_id TEXT;
  ALTER TABLE artifacts ADD COLUMN media TEXT NOT NULL DEFAULT 'document';
  ALTER TABLE revisions ADD COLUMN ref TEXT;
  ALTER TABLE revisions ADD COLUMN worker TEXT;
  ALTER TABLE revisions ADD COLUMN job_id TEXT;
  ALTER TABLE decisions ADD COLUMN choice TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN github_repo TEXT;
  ALTER TABLE runs ADD COLUMN vercel_project TEXT;
  ALTER TABLE runs ADD COLUMN deployment_id TEXT;
  `,
  `
  ALTER TABLE stages ADD COLUMN worker_override TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN brand_kit TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN site_note TEXT;
  `,
  `
  CREATE TABLE IF NOT EXISTS concept_notes (
    run_id     TEXT NOT NULL,
    stage      TEXT NOT NULL,
    revision   INTEGER NOT NULL,
    concept    TEXT NOT NULL,
    note       TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (run_id, stage, revision, concept)
  );
  ALTER TABLE decisions ADD COLUMN concept_notes TEXT;
  `,
  `
  CREATE TABLE IF NOT EXISTS page_notes (
    run_id     TEXT NOT NULL,
    stage      TEXT NOT NULL,
    revision   INTEGER NOT NULL,
    route      TEXT NOT NULL,
    notes      TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (run_id, stage, revision, route)
  );
  ALTER TABLE decisions ADD COLUMN page_notes TEXT;
  ALTER TABLE artifacts ADD COLUMN digest TEXT;
  `,
  `
  ALTER TABLE revisions ADD COLUMN review TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN feature_settings TEXT;
  `,
  `
  ALTER TABLE runs ADD COLUMN motion_ref TEXT;
  ALTER TABLE runs ADD COLUMN motion_base TEXT;
  `,
  `
  CREATE TABLE IF NOT EXISTS design_fingerprints (
    run_id         TEXT NOT NULL,
    concept        TEXT NOT NULL,
    niche          TEXT NOT NULL,
    market         TEXT NOT NULL,
    direction      TEXT NOT NULL,
    wildcard       INTEGER NOT NULL DEFAULT 0,
    palette_family TEXT NOT NULL,
    display_font   TEXT,
    text_font      TEXT,
    palette        TEXT NOT NULL DEFAULT '[]',
    hero_layout    TEXT,
    score          INTEGER,
    passed         INTEGER,
    auto_revised   INTEGER NOT NULL DEFAULT 0,
    escalated      INTEGER NOT NULL DEFAULT 0,
    reason         TEXT,
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    PRIMARY KEY (run_id, concept)
  );
  CREATE INDEX IF NOT EXISTS idx_design_fingerprints_niche ON design_fingerprints(niche);
  CREATE INDEX IF NOT EXISTS idx_design_fingerprints_market ON design_fingerprints(market);
  `,
  `
  ALTER TABLE design_fingerprints ADD COLUMN composition TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN nav TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN motion TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN pair_display TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN pair_text TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN generation INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE design_fingerprints ADD COLUMN skeleton TEXT;
  ALTER TABLE design_fingerprints ADD COLUMN headline TEXT;
  CREATE TABLE IF NOT EXISTS design_fingerprint_history AS SELECT * FROM design_fingerprints WHERE 0;
  CREATE INDEX IF NOT EXISTS idx_design_history_run ON design_fingerprint_history(run_id);
  ALTER TABLE runs ADD COLUMN art_budget REAL NOT NULL DEFAULT 0;
  ALTER TABLE runs ADD COLUMN art_spent REAL NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE runs ADD COLUMN build_mode TEXT NOT NULL DEFAULT 'website';
  ALTER TABLE runs ADD COLUMN software_brief TEXT;
  ALTER TABLE runs ADD COLUMN reference_asset_ids TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE runs ADD COLUMN storyboard_choice TEXT;
  `,
];

export function rebuildDatabase(): DatabaseSync {
  const file = path.join(uiStateDir(), "website-rebuild.db");
  if (opened?.file === file) return opened.db;
  closeRebuildDatabase();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  const [{ user_version: version }] = db.prepare("PRAGMA user_version").all() as unknown as { user_version: number }[];
  for (let index = version; index < MIGRATIONS.length; index += 1) db.exec(MIGRATIONS[index]);
  if (version < MIGRATIONS.length) db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
  opened = { file, db };
  return db;
}

export function closeRebuildDatabase(): void {
  opened?.db.close();
  opened = undefined;
}

/** Where "now" comes from. Tests pin it to make leases expire on demand. */
export const rebuildClock = { now: (): number => Date.now() };
const iso = () => new Date(rebuildClock.now()).toISOString();

interface RunRow {
  id: string;
  prospect_id: string;
  company: string;
  company_slug: string;
  website_url: string;
  target_market: string;
  location: string;
  conversion_goal: string;
  required_functions: string;
  design_template: string;
  worker_plan: string;
  skill_id: string;
  skill_version: string;
  workspace_slug: string | null;
  repo_path: string | null;
  hero_choice: string | null;
  build_mode: string | null;
  software_brief: string | null;
  reference_asset_ids: string | null;
  storyboard_choice: string | null;
  brand_kit: string | null;
  site_note: string | null;
  motion_ref: string | null;
  motion_base: string | null;
  art_budget: number | null;
  art_spent: number | null;
  github_repo: string | null;
  vercel_project: string | null;
  deployment_id: string | null;
  preview_url: string | null;
  created_at: string;
  updated_at: string;
}

interface StageRow {
  stage: RebuildStageId;
  status: RebuildStageStatus;
  activity: string | null;
  blocker: string | null;
  attempts: number;
  revision: number;
  approved_revision: number | null;
  started_at: string | null;
  finished_at: string | null;
  job_id: string | null;
  worker_override: string | null;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function stagesOf(runId: string): RebuildStage[] {
  const rows = rebuildDatabase().prepare("SELECT * FROM stages WHERE run_id = ?").all(runId) as unknown as StageRow[];
  return STAGE_ORDER.map((id) => rows.find((row) => row.stage === id)).filter((row): row is StageRow => Boolean(row)).map((row) => ({
    id: row.stage,
    status: row.status,
    activity: row.activity ?? undefined,
    blocker: row.blocker ?? undefined,
    attempts: row.attempts,
    revision: row.revision,
    approvedRevision: row.approved_revision ?? undefined,
    startedAt: row.started_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
    jobId: row.job_id ?? undefined,
    workerOverride: WorkerIdSchema.safeParse(row.worker_override).data,
  }));
}

/** The hero concepts' directions and scores, for the page. The full fingerprints stay in design-fingerprints.ts. */
function designConceptsOf(runId: string): RebuildDesignConcept[] {
  const rows = rebuildDatabase()
    .prepare("SELECT concept, direction, composition, nav, motion, wildcard, score, passed, auto_revised, escalated, reason FROM design_fingerprints WHERE run_id = ? ORDER BY concept")
    .all(runId) as unknown as { concept: string; direction: string; composition: string | null; nav: string | null; motion: string | null; wildcard: number; score: number | null; passed: number | null; auto_revised: number; escalated: number; reason: string | null }[];
  return rows
    .filter((entry) => (HERO_CONCEPTS as readonly string[]).includes(entry.concept))
    .map((entry) => ({
      concept: entry.concept as RebuildDesignConcept["concept"],
      direction: entry.direction,
      directionName: DIRECTION_BY_ID.get(entry.direction)?.name ?? entry.direction,
      compositionName: entry.composition ? COMPOSITION_BY_ID.get(entry.composition)?.name : undefined,
      navName: entry.nav ? NAV_BY_ID.get(entry.nav)?.name : undefined,
      motionName: entry.motion ? MOTION_BY_ID.get(entry.motion)?.name : undefined,
      wildcard: entry.wildcard === 1,
      score: entry.score ?? undefined,
      passed: entry.passed === null ? undefined : entry.passed === 1,
      autoRevised: entry.auto_revised === 1,
      escalated: entry.escalated === 1,
      reason: entry.reason ?? undefined,
    }));
}

function toRun(row: RunRow, withDetail: boolean): RebuildRun {
  const db = rebuildDatabase();
  const plan = RebuildWorkerPlanSchema.safeParse(parseJson(row.worker_plan, {}));
  return {
    id: row.id,
    prospectId: row.prospect_id,
    company: row.company,
    companySlug: row.company_slug,
    websiteUrl: row.website_url,
    targetMarket: row.target_market,
    location: row.location,
    conversionGoal: row.conversion_goal,
    requiredFunctions: parseJson<RebuildFunction[]>(row.required_functions, []),
    designTemplate: row.design_template,
    workerPlan: plan.success ? plan.data : DEFAULT_WORKER_PLAN,
    skillId: row.skill_id,
    skillVersion: row.skill_version,
    workspaceSlug: row.workspace_slug ?? undefined,
    repoPath: row.repo_path ?? undefined,
    artBudget: row.art_budget ?? 0,
    artSpent: row.art_spent ?? 0,
    heroChoice: row.hero_choice ?? undefined,
    storyboardChoice: row.storyboard_choice ?? undefined,
    buildMode: BuildModeSchema.catch("website").parse(row.build_mode),
    softwareBrief: row.software_brief ?? undefined,
    referenceAssetIds: parseJson<string[]>(row.reference_asset_ids ?? "[]", []),
    siteNote: row.site_note ?? undefined,
    motionRef: row.motion_ref ?? undefined,
    motionBase: row.motion_base ?? undefined,
    brandKit: row.brand_kit ? BrandKitSchema.safeParse(parseJson(row.brand_kit, null)).data : undefined,
    githubRepo: row.github_repo ?? undefined,
    vercelProject: row.vercel_project ?? undefined,
    deploymentId: row.deployment_id ?? undefined,
    previewUrl: row.preview_url ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stages: stagesOf(row.id),
    artifacts: withDetail
      ? (db.prepare("SELECT * FROM artifacts WHERE run_id = ? ORDER BY created_at, title").all(row.id) as unknown as { id: string; stage: RebuildStageId; media: "document" | "image"; title: string; path: string; href: string; revision: number; created_at: string; digest: string | null }[]).map(
          (artifact): RebuildArtifact => ({ id: artifact.id, stage: artifact.stage, media: artifact.media, title: artifact.title, path: artifact.path, href: artifact.media === "image" ? `/api/rebuilds/${encodeURIComponent(row.id)}/artifacts/${encodeURIComponent(artifact.id)}` : artifact.href, revision: artifact.revision, digest: artifact.digest ?? undefined, createdAt: artifact.created_at }),
        )
      : [],
    revisions: withDetail
      ? (db.prepare("SELECT * FROM revisions WHERE run_id = ? ORDER BY created_at").all(row.id) as unknown as { stage: RebuildStageId; revision: number; summary: string; artifact_ids: string; ref: string | null; worker: string | null; job_id: string | null; review: string | null; created_at: string }[]).map(
          (revision): RebuildRevision => ({ stage: revision.stage, revision: revision.revision, summary: revision.summary, artifactIds: parseJson<string[]>(revision.artifact_ids, []), ref: revision.ref ?? undefined, worker: revision.worker ?? undefined, jobId: revision.job_id ?? undefined, review: revision.review ? parseJson<ReviewVerdict | undefined>(revision.review, undefined) : undefined, createdAt: revision.created_at }),
        )
      : [],
    decisions: withDetail
      ? (db.prepare("SELECT * FROM decisions WHERE run_id = ? ORDER BY at").all(row.id) as unknown as { id: string; stage: RebuildStageId; revision: number; decision: "approved" | "changes_requested"; note: string | null; choice: string | null; concept_notes: string | null; page_notes: string | null; at: string }[]).map(
          (decision): RebuildDecision => ({ id: decision.id, stage: decision.stage, revision: decision.revision, decision: decision.decision, note: decision.note ?? undefined, choice: decision.choice ?? undefined, conceptNotes: decision.concept_notes ? parseJson<Record<string, string>>(decision.concept_notes, {}) : undefined, pageNotes: decision.page_notes ? parseJson<PageNotesByRoute>(decision.page_notes, {}) : undefined, at: decision.at }),
        )
      : [],
    conceptNotes: withDetail
      ? (db.prepare("SELECT stage, revision, concept, note FROM concept_notes WHERE run_id = ? ORDER BY revision, concept").all(row.id) as unknown as { stage: RebuildStageId; revision: number; concept: string; note: string }[])
      : [],
    pageNotes: withDetail
      ? (db.prepare("SELECT stage, revision, route, notes FROM page_notes WHERE run_id = ? ORDER BY revision, route").all(row.id) as unknown as { stage: RebuildStageId; revision: number; route: string; notes: string }[]).map((entry) => ({ stage: entry.stage, revision: entry.revision, route: entry.route, notes: parseJson<PageNote[]>(entry.notes, []) }))
      : [],
    designConcepts: withDetail ? designConceptsOf(row.id) : [],
    events: withDetail
      ? (db.prepare("SELECT * FROM events WHERE run_id = ? ORDER BY id DESC LIMIT 200").all(row.id) as unknown as { id: number; stage: RebuildStageId | null; at: string; level: RebuildEvent["level"]; message: string }[]).map(
          (event): RebuildEvent => ({ id: event.id, stage: event.stage ?? undefined, at: event.at, level: event.level, message: event.message }),
        )
      : [],
  };
}

/**
 * Whether a run logged a message matching a pattern (an SQL LIKE pattern).
 * The log says whether the workspace and the GitHub repo were made by the run
 * or already existed, which is what a cleanup must know before deleting.
 */
export function runLogged(runId: string, likePattern: string): boolean {
  return Boolean(rebuildDatabase().prepare("SELECT 1 FROM events WHERE run_id = ? AND message LIKE ? LIMIT 1").get(runId, likePattern));
}

/** Whether any stage of a run is working right now. */
export function runIsActive(runId: string): boolean {
  return Boolean(rebuildDatabase().prepare("SELECT 1 FROM stages WHERE run_id = ? AND status = 'in_progress' LIMIT 1").get(runId));
}

/** Removes a run and everything recorded about it. The run's files and remote projects are not touched. */
export function deleteRunRecords(runId: string): void {
  const db = rebuildDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const table of ["events", "design_fingerprints", "design_fingerprint_history", "page_notes", "concept_notes", "decisions", "revisions", "artifacts", "stages"]) {
      db.prepare(`DELETE FROM ${table} WHERE run_id = ?`).run(runId);
    }
    db.prepare("DELETE FROM runs WHERE id = ?").run(runId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function readRun(id: string): RebuildRun {
  const row = rebuildDatabase().prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
  if (!row) throw new RebuildError("That rebuild does not exist.", 404);
  return toRun(row, true);
}

export function runForProspect(prospectId: string): RebuildRun | undefined {
  const row = rebuildDatabase().prepare("SELECT * FROM runs WHERE prospect_id = ?").get(prospectId) as RunRow | undefined;
  return row ? toRun(row, true) : undefined;
}

/** Runs on this skill that still have work left: what disabling it would pause. */
export function activeRunCount(skillId: string): number {
  const row = rebuildDatabase()
    .prepare("SELECT COUNT(DISTINCT runs.id) AS n FROM runs JOIN stages ON stages.run_id = runs.id WHERE runs.skill_id = ? AND stages.status != 'complete'")
    .get(skillId) as { n: number };
  return row.n;
}

/** The rebuild a workspace belongs to, if it is a client rebuild's workspace. The newest wins. */
export function runForWorkspace(slug: string): RebuildRun | undefined {
  const row = rebuildDatabase().prepare("SELECT * FROM runs WHERE workspace_slug = ? ORDER BY created_at DESC LIMIT 1").get(slug) as RunRow | undefined;
  return row ? toRun(row, true) : undefined;
}

export function listRuns(): RebuildRunSummary[] {
  const rows = rebuildDatabase().prepare("SELECT * FROM runs ORDER BY updated_at DESC").all() as unknown as RunRow[];
  return rows.map((row) => {
    const run = toRun(row, false);
    return { id: run.id, prospectId: run.prospectId, company: run.company, workspaceSlug: run.workspaceSlug, previewUrl: run.previewUrl, updatedAt: run.updatedAt, stages: run.stages };
  });
}

export interface NewRun {
  prospectId: string;
  company: string;
  websiteUrl: string;
  targetMarket: string;
  location: string;
  conversionGoal: string;
  requiredFunctions: RebuildFunction[];
  buildMode?: BuildMode;
  softwareBrief?: string;
  referenceAssetIds?: string[];
  designTemplate: string;
  workerPlan?: RebuildWorkerPlan;
  skillVersion: string;
}

/**
 * One rebuild per prospect: starting again returns the run already there,
 * so a double click or a retried request never makes a second workspace.
 */
export function createOrReuseRun(input: NewRun): { run: RebuildRun; created: boolean } {
  const existing = runForProspect(input.prospectId);
  if (existing) return { run: existing, created: false };

  const db = rebuildDatabase();
  const id = randomUUID();
  const now = iso();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      `INSERT INTO runs (id, prospect_id, company, company_slug, website_url, target_market, location, conversion_goal, required_functions, design_template, worker_plan, skill_id, skill_version, created_at, updated_at, build_mode, software_brief, reference_asset_ids)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.prospectId,
      input.company,
      companyFileSlug(input.company),
      input.websiteUrl,
      input.targetMarket,
      input.location,
      input.conversionGoal,
      JSON.stringify(input.requiredFunctions),
      input.designTemplate,
      JSON.stringify(input.workerPlan ?? DEFAULT_WORKER_PLAN),
      REBUILD_SKILL_ID,
      input.skillVersion,
      now,
      now,
      input.buildMode ?? "website",
      input.buildMode === "software" ? input.softwareBrief?.trim() || null : null,
      JSON.stringify(input.referenceAssetIds ?? []),
    );
    const insert = db.prepare("INSERT INTO stages (run_id, stage, status) VALUES (?, ?, 'not_started')");
    for (const stage of STAGE_ORDER) insert.run(id, stage);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    // Two requests raced: the other one made it. Hand back that run.
    const raced = runForProspect(input.prospectId);
    if (raced) return { run: raced, created: false };
    throw error;
  }
  logEvent(id, undefined, "info", `Rebuild started for ${input.company} using ${REBUILD_SKILL_ID} v${input.skillVersion}.`);
  return { run: readRun(id), created: true };
}

/**
 * Changes what a run builds. Refused while any stage is working or once the
 * features are approved. `startStoryboards` gives an older run the storyboard
 * stage and sends the hero back to wait for it; the hero's revisions,
 * decisions and notes (an open change request included) stay.
 */
export function updatePlan(runId: string, input: RebuildPlanInput): void {
  const plan = RebuildPlanInputSchema.parse(input);
  const run = readRun(runId);
  if (run.stages.some((stage) => stage.status === "in_progress")) throw new RebuildError("A stage is working right now. Wait for it to finish, then change the plan.", 409);
  const stageOf = (id: RebuildStageId) => run.stages.find((stage) => stage.id === id);
  const functions = stageOf("functions");
  if (functions?.status === "complete" && functions.approvedRevision !== undefined) throw new RebuildError("The features are already approved, so the plan can no longer change.", 409);
  if (plan.startStoryboards) {
    if (stageOf("storyboard")) throw new RebuildError("This rebuild already has the storyboard step.", 409);
    if (stageOf("research")?.status !== "complete") throw new RebuildError("Research has to finish before storyboards can start.", 409);
    const hero = stageOf("hero");
    if (hero?.status === "complete") throw new RebuildError("The hero is already approved, so storyboards can no longer come before it.", 409);
  }
  const db = rebuildDatabase();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE runs SET build_mode = ?, software_brief = ?, required_functions = ?, reference_asset_ids = ?, updated_at = ? WHERE id = ?").run(
      plan.buildMode,
      plan.buildMode === "software" ? plan.softwareBrief?.trim() || null : null,
      JSON.stringify(plan.requiredFunctions),
      JSON.stringify(plan.referenceAssetIds),
      iso(),
      runId,
    );
    if (plan.startStoryboards) {
      db.prepare("INSERT INTO stages (run_id, stage, status) VALUES (?, 'storyboard', 'not_started')").run(runId);
      db.prepare("UPDATE stages SET status = 'not_started', blocker = NULL, activity = NULL, lease_owner = NULL, lease_until = NULL, job_id = NULL WHERE run_id = ? AND stage = 'hero'").run(runId);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  logEvent(runId, undefined, "info", `The plan was changed: ${BUILD_MODE_LABEL[plan.buildMode]}${plan.startStoryboards ? ", with storyboards before the hero" : ""}.`);
}

function touch(runId: string): void {
  rebuildDatabase().prepare("UPDATE runs SET updated_at = ? WHERE id = ?").run(iso(), runId);
}

export function setRunField(
  runId: string,
  field: "workspace_slug" | "preview_url" | "repo_path" | "github_repo" | "vercel_project" | "deployment_id" | "site_note" | "motion_ref" | "motion_base",
  value: string,
): void {
  rebuildDatabase().prepare(`UPDATE runs SET ${field} = ?, updated_at = ? WHERE id = ?`).run(value, iso(), runId);
}

/** Replaces the run's brand kit. Validated here, so a bad kit never reaches a worker. */
export function setBrandKit(runId: string, kit: BrandKit): void {
  const parsed = BrandKitSchema.parse(kit);
  rebuildDatabase().prepare("UPDATE runs SET brand_kit = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(parsed), iso(), runId);
}

/**
 * A person's changes to the kit: the order and inclusion of the images,
 * images removed, and the colours and fonts. Every existing asset must be
 * named exactly once, as kept or removed, so a stale page cannot silently
 * drop an image someone uploaded meanwhile. A removed image leaves the kit;
 * its captured file stays with the run's reports.
 */
export function editBrandKit(runId: string, edit: BrandKitEdit): RebuildRun {
  const run = readRun(runId);
  if (!run.brandKit) throw new RebuildError("This rebuild has no brand kit yet. It is made when the website capture finishes.");
  const known = new Map(run.brandKit.assets.map((asset) => [asset.id, asset]));
  const named = [...edit.assets.map((entry) => entry.id), ...edit.removed];
  const listed = new Set(named);
  if (listed.size !== named.length || listed.size !== known.size || [...listed].some((id) => !known.has(id))) {
    throw new RebuildError("The brand kit changed since this page loaded. Reload and try again.");
  }
  const seen = new Set<string>();
  const colors = edit.colors.filter((color) => {
    const key = `${color.role}:${color.hex}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  setBrandKit(runId, {
    ...run.brandKit,
    source: "edited",
    assets: edit.assets.map((entry) => ({ ...(known.get(entry.id) as BrandAsset), include: entry.include })),
    colors: colors.map((color) => ({ ...color, weight: run.brandKit?.colors.find((old) => old.hex === color.hex && old.role === color.role)?.weight ?? 1 })),
    fonts: edit.fonts,
  });
  logEvent(
    runId,
    "capture",
    "info",
    `The brand kit was edited${edit.removed.length > 0 ? `, ${edit.removed.length} image${edit.removed.length === 1 ? "" : "s"} removed` : ""}. The next hero or build revision uses it.`,
  );
  return readRun(runId);
}

/** Adds an uploaded image to the kit: a logo goes first, so it becomes the primary one. */
export function addBrandAsset(runId: string, asset: BrandAsset): RebuildRun {
  const run = readRun(runId);
  const kit = run.brandKit ?? { capturedAt: iso(), source: "edited" as const, assets: [], colors: [], fonts: [] };
  if (kit.assets.length >= MAX_BRAND_ASSETS) throw new RebuildError(`A brand kit holds at most ${MAX_BRAND_ASSETS} images. Leave some out or remove them first.`);
  setBrandKit(runId, { ...kit, source: "edited", assets: asset.kind === "logo" ? [asset, ...kit.assets] : [...kit.assets, asset] });
  logEvent(runId, "capture", "info", `A ${asset.kind} was added to the brand kit.`);
  return readRun(runId);
}

export function logEvent(runId: string, stage: RebuildStageId | undefined, level: RebuildEvent["level"], message: string): void {
  rebuildDatabase().prepare("INSERT INTO events (run_id, stage, at, level, message) VALUES (?, ?, ?, ?, ?)").run(runId, stage ?? null, iso(), level, message.slice(0, 2000));
}

/**
 * Why a stage cannot start yet, or undefined when it can. Every earlier stage
 * must be complete, and every earlier gated stage must have its latest
 * revision approved: approving revision 1 says nothing about revision 2.
 */
export function startBlocker(run: RebuildRun, stage: RebuildStageId): string | undefined {
  const index = STAGE_ORDER.indexOf(stage);
  // By position in the order, not in the list: runs from before storyboards have no such stage.
  for (const earlier of run.stages.filter((entry) => STAGE_ORDER.indexOf(entry.id) < index)) {
    if (earlier.status === "awaiting_approval") return `Waiting for approval of ${earlier.id} revision ${earlier.revision}.`;
    if (earlier.status !== "complete") return `Waiting for ${earlier.id} to finish.`;
    if (GATED_STAGES.has(earlier.id) && earlier.approvedRevision !== earlier.revision) {
      return `Waiting for approval of ${earlier.id} revision ${earlier.revision}.`;
    }
  }
  return undefined;
}

/** How long a worker may hold a stage without a heartbeat before it counts as abandoned. */
export const LEASE_MS = 10 * 60 * 1000;

/**
 * Takes the stage for one worker. Succeeds only if it is ready to start and
 * nobody else holds it; a lease left by a crashed process is taken over once
 * it expires.
 */
export function claimStage(runId: string, stage: RebuildStageId, owner: string): boolean {
  const run = readRun(runId);
  if (startBlocker(run, stage)) return false;
  const now = rebuildClock.now();
  const result = rebuildDatabase()
    .prepare(
      `UPDATE stages SET status = 'in_progress', lease_owner = ?, lease_until = ?, attempts = attempts + 1,
         started_at = ?, finished_at = NULL, blocker = NULL, activity = 'Starting'
       WHERE run_id = ? AND stage = ? AND status = 'not_started' AND (lease_until IS NULL OR lease_until < ?)`,
    )
    .run(owner, now + LEASE_MS, iso(), runId, stage, now);
  if (Number(result.changes) !== 1) return false;
  touch(runId);
  return true;
}

function requireLease(runId: string, stage: RebuildStageId, owner: string): void {
  const row = rebuildDatabase().prepare("SELECT lease_owner FROM stages WHERE run_id = ? AND stage = ?").get(runId, stage) as { lease_owner: string | null } | undefined;
  if (row?.lease_owner !== owner) throw new RebuildError("This stage was taken over by another worker.");
}

/** Reports progress and renews the lease. */
export function setActivity(runId: string, stage: RebuildStageId, owner: string, activity: string): void {
  requireLease(runId, stage, owner);
  rebuildDatabase()
    .prepare("UPDATE stages SET activity = ?, lease_until = ? WHERE run_id = ? AND stage = ?")
    .run(activity.slice(0, 300), rebuildClock.now() + LEASE_MS, runId, stage);
  touch(runId);
}

/** Records a report file the stage wrote. Retrying replaces the row for the same file instead of adding another. */
export function recordArtifact(runId: string, stage: RebuildStageId, input: { title: string; path: string; href: string; revision: number; media?: "document" | "image"; digest?: string }): string {
  const db = rebuildDatabase();
  const existing = db.prepare("SELECT id FROM artifacts WHERE run_id = ? AND path = ?").get(runId, input.path) as { id: string } | undefined;
  const id = existing?.id ?? randomUUID();
  db.prepare(
    `INSERT INTO artifacts (id, run_id, stage, title, path, href, revision, created_at, media, digest) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(run_id, path) DO UPDATE SET title = excluded.title, href = excluded.href, revision = excluded.revision, created_at = excluded.created_at, media = excluded.media, digest = excluded.digest`,
  ).run(id, runId, stage, input.title, input.path, input.href, input.revision, iso(), input.media ?? "document", input.digest ?? null);
  return id;
}

/**
 * Ends a stage's attempt with a new revision of its deliverable. A gated stage
 * then waits for approval of exactly that revision; any later stage that had
 * already moved on is paused, because what it built on has changed.
 */
export function completeStage(
  runId: string,
  stage: RebuildStageId,
  owner: string,
  summary: string,
  artifactIds: readonly string[],
  meta: { ref?: string; worker?: string; jobId?: string; review?: ReviewVerdict } = {},
): number {
  requireLease(runId, stage, owner);
  const db = rebuildDatabase();
  const gated = GATED_STAGES.has(stage);
  db.exec("BEGIN IMMEDIATE");
  try {
    const { revision } = db.prepare("SELECT revision FROM stages WHERE run_id = ? AND stage = ?").get(runId, stage) as { revision: number };
    const next = revision + 1;
    db.prepare("INSERT INTO revisions (run_id, stage, revision, summary, artifact_ids, created_at, ref, worker, job_id, review) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      runId, stage, next, summary.slice(0, 2000), JSON.stringify(artifactIds), iso(), meta.ref ?? null, meta.worker ?? null, meta.jobId ?? null, meta.review ? JSON.stringify(meta.review) : null,
    );
    db.prepare(
      `UPDATE stages SET status = ?, revision = ?, approved_revision = CASE WHEN ? THEN approved_revision ELSE ? END,
         activity = NULL, blocker = NULL, lease_owner = NULL, lease_until = NULL, finished_at = ?, job_id = NULL
       WHERE run_id = ? AND stage = ?`,
    ).run(gated ? "awaiting_approval" : "complete", next, gated ? 1 : 0, next, iso(), runId, stage);

    for (const later of STAGE_ORDER.slice(STAGE_ORDER.indexOf(stage) + 1)) {
      db.prepare(
        `UPDATE stages SET status = 'blocked', blocker = ?, lease_owner = NULL, lease_until = NULL
         WHERE run_id = ? AND stage = ? AND status IN ('in_progress', 'awaiting_approval', 'complete')`,
      ).run(`Paused: ${stage} changed to revision ${next}. Retry once it is approved.`, runId, later);
    }
    db.exec("COMMIT");
    logEvent(runId, stage, "info", gated ? `Revision ${next} is ready for your review.` : `Done. ${summary}`);
    touch(runId);
    return next;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Remembers the worker job a stage is waiting on, so a retry or a restart resumes it rather than starting a duplicate. */
export function setStageJob(runId: string, stage: RebuildStageId, owner: string, jobId: string | null): void {
  requireLease(runId, stage, owner);
  rebuildDatabase().prepare("UPDATE stages SET job_id = ? WHERE run_id = ? AND stage = ?").run(jobId, runId, stage);
}

/** Ends an attempt that could not finish. The stage waits for a person to retry it. */
export function blockStage(runId: string, stage: RebuildStageId, owner: string | undefined, blocker: string): void {
  if (owner) requireLease(runId, stage, owner);
  rebuildDatabase()
    .prepare("UPDATE stages SET status = 'blocked', blocker = ?, activity = NULL, lease_owner = NULL, lease_until = NULL, finished_at = ? WHERE run_id = ? AND stage = ?")
    .run(blocker.slice(0, 2000), iso(), runId, stage);
  logEvent(runId, stage, "warning", blocker);
  touch(runId);
}

/** Puts a blocked stage back in the queue. Its reports and earlier revisions stay. */
/**
 * Opens a finished (or stopped) preview again so it publishes a new commit:
 * the motion pass. Its earlier revisions and reports stay.
 */
export function reopenPreview(runId: string, reason: string): void {
  const result = rebuildDatabase()
    .prepare("UPDATE stages SET status = 'not_started', blocker = NULL, activity = NULL, job_id = NULL WHERE run_id = ? AND stage = 'preview' AND status IN ('complete', 'blocked')")
    .run(runId);
  if (Number(result.changes) !== 1) throw new RebuildError("The preview is still being published. Wait for it to finish.");
  logEvent(runId, "preview", "info", reason);
  touch(runId);
}

export function resetForRetry(runId: string, stage: RebuildStageId, worker?: string): void {
  // Choosing a worker forgets the job the stage was waiting on: the next attempt is a fresh one with that worker.
  const result = worker
    ? rebuildDatabase()
        .prepare("UPDATE stages SET status = 'not_started', blocker = NULL, activity = NULL, worker_override = ?, job_id = NULL WHERE run_id = ? AND stage = ? AND status = 'blocked'")
        .run(worker === "plan" ? null : worker, runId, stage)
    : rebuildDatabase()
        .prepare("UPDATE stages SET status = 'not_started', blocker = NULL, activity = NULL WHERE run_id = ? AND stage = ? AND status = 'blocked'")
        .run(runId, stage);
  if (Number(result.changes) !== 1) throw new RebuildError("Only a blocked stage can be retried.");
  logEvent(runId, stage, "info", worker === "plan" ? "Retry requested with the stage's usual worker order." : worker ? `Retry requested with ${worker}.` : "Retry requested.");
  touch(runId);
}

/**
 * A person's decision on one revision of a gated stage. Refused unless that
 * revision is the latest and is waiting for review, so an approval can never
 * land on a deliverable nobody looked at.
 */
export function decide(runId: string, stage: RebuildStageId, revision: number, decision: "approved" | "changes_requested", note?: string, choice?: string, conceptNotes?: Record<string, string | undefined>, pageNotes?: PageNotesByRoute, overrideReview = false): void {
  if (!GATED_STAGES.has(stage)) throw new RebuildError(`${stage} has no approval checkpoint.`, 422);
  const perConcept = Object.fromEntries(Object.entries(conceptNotes ?? {}).flatMap(([concept, text]) => (text?.trim() ? [[concept, text.trim()]] : [])));
  if (Object.keys(perConcept).length > 0 && stage !== "hero") throw new RebuildError("Only the hero concepts take per-concept notes.", 422);
  if (pageNotes && Object.keys(pageNotes).length > 0 && stage !== BASELINE_STAGE) throw new RebuildError("Only the baseline takes per-page notes.", 422);
  const db = rebuildDatabase();
  // What the person sent, or else what they saved while reviewing. Only a request for changes carries page notes.
  const perPage = decision === "changes_requested" && stage === BASELINE_STAGE ? writtenPageNotes(pageNotes ?? savedPageNotes(runId, stage, revision)) : {};
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db.prepare("SELECT status, revision FROM stages WHERE run_id = ? AND stage = ?").get(runId, stage) as { status: RebuildStageStatus; revision: number } | undefined;
    if (!row) throw new RebuildError("That rebuild does not exist.", 404);
    if (row.revision !== revision) throw new RebuildError(`Revision ${revision} is not the latest. Review revision ${row.revision} instead.`);
    if (row.status !== "awaiting_approval") throw new RebuildError("This revision is not waiting for review.");
    if (decision === "changes_requested" && !note?.trim() && Object.keys(perConcept).length === 0 && Object.keys(perPage).length === 0) throw new RebuildError("Say what should change.", 422);
    if (decision === "approved" && stage === BASELINE_STAGE) {
      const shots = db.prepare("SELECT title FROM artifacts WHERE run_id = ? AND stage = ? AND revision = ? AND media = 'image'").all(runId, stage, revision) as unknown as { title: string }[];
      const desktop = shots.filter((shot) => shot.title.endsWith("(desktop)")).length;
      const mobile = shots.filter((shot) => shot.title.endsWith("(mobile)")).length;
      if (desktop === 0 || desktop !== mobile) throw new RebuildError("The baseline has no complete snapshots of every page yet. Retry to photograph it again.");
    }
    // A reviewer's blockers are a stop sign: approving past them is said out loud, never a slip.
    if (decision === "approved" && !overrideReview) {
      const reviewed = db.prepare("SELECT review FROM revisions WHERE run_id = ? AND stage = ? AND revision = ?").get(runId, stage, revision) as { review: string | null } | undefined;
      const verdict = reviewed?.review ? parseJson<ReviewVerdict | undefined>(reviewed.review, undefined) : undefined;
      if (verdict && verdict.blockers > 0) {
        throw new RebuildError(`The reviewer found ${verdict.blockers} blocker${verdict.blockers === 1 ? "" : "s"} in revision ${revision}. Request changes, or approve anyway.`, 409);
      }
    }
    // The build follows one concept, so approving the concepts means choosing one of them.
    if (stage === "hero" && decision === "approved" && !(HERO_CONCEPTS as readonly string[]).includes(choice ?? "")) {
      throw new RebuildError("Choose which concept to build before approving.", 422);
    }
    if (stage === "storyboard" && decision === "approved" && !(STORYBOARD_IDS as readonly string[]).includes(choice ?? "")) {
      throw new RebuildError("Choose which storyboard to design from before approving.", 422);
    }

    db.prepare("INSERT INTO decisions (id, run_id, stage, revision, decision, note, at, choice, concept_notes, page_notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      randomUUID(),
      runId,
      stage,
      revision,
      decision,
      note?.trim() || null,
      iso(),
      choice ?? null,
      Object.keys(perConcept).length > 0 ? JSON.stringify(perConcept) : null,
      Object.keys(perPage).length > 0 ? JSON.stringify(perPage) : null,
    );
    if (decision === "approved") {
      db.prepare("UPDATE stages SET status = 'complete', approved_revision = ? WHERE run_id = ? AND stage = ?").run(revision, runId, stage);
      if (stage === "hero") db.prepare("UPDATE runs SET hero_choice = ? WHERE id = ?").run(choice ?? null, runId);
      if (stage === "storyboard") db.prepare("UPDATE runs SET storyboard_choice = ? WHERE id = ?").run(choice ?? null, runId);
    } else {
      // Back in the queue for a new revision that answers the note.
      db.prepare("UPDATE stages SET status = 'not_started', activity = ? WHERE run_id = ? AND stage = ?").run(`Changes requested on revision ${revision}`, runId, stage);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  logEvent(runId, stage, "info", decision === "approved" ? `Revision ${revision} approved${choice ? ` with ${choice}` : ""}.` : `Changes requested on revision ${revision}: ${[note?.trim(), ...Object.entries(perConcept).map(([concept, text]) => `${concept}: ${text}`), ...Object.entries(perPage).map(([route, notes]) => `${route}: ${notes.map((entry) => entry.text).join(" / ")}`)].filter(Boolean).join(" | ")}`);
  touch(runId);
}

/** Drops pages with no words in them, so an empty note never reaches a worker or the history. */
function writtenPageNotes(pageNotes: PageNotesByRoute): PageNotesByRoute {
  return Object.fromEntries(Object.entries(pageNotes).flatMap(([route, notes]) => {
    const written = notes.filter((note) => note.text.trim()).map((note) => ({ ...note, text: note.text.trim() }));
    return written.length > 0 ? [[route, written]] : [];
  }));
}

/** The page notes saved while reviewing one revision, by route. */
export function savedPageNotes(runId: string, stage: RebuildStageId, revision: number): PageNotesByRoute {
  const rows = rebuildDatabase().prepare("SELECT route, notes FROM page_notes WHERE run_id = ? AND stage = ? AND revision = ? ORDER BY route").all(runId, stage, revision) as unknown as { route: string; notes: string }[];
  return Object.fromEntries(rows.map((entry) => [entry.route, parseJson<PageNote[]>(entry.notes, [])]));
}

/** Replaces the notes on one page of the baseline revision waiting for review; no notes clears the page. Survives refresh and is sent with the decision. */
export function savePageNotes(runId: string, stage: RebuildStageId, revision: number, route: string, notes: readonly PageNote[]): void {
  if (stage !== BASELINE_STAGE) throw new RebuildError("Only the baseline takes per-page notes.", 422);
  const db = rebuildDatabase();
  const row = db.prepare("SELECT status, revision FROM stages WHERE run_id = ? AND stage = ?").get(runId, stage) as { status: RebuildStageStatus; revision: number } | undefined;
  if (!row) throw new RebuildError("That rebuild does not exist.", 404);
  if (row.revision !== revision) throw new RebuildError(`Revision ${revision} is not the latest. Review revision ${row.revision} instead.`);
  if (row.status !== "awaiting_approval") throw new RebuildError("This revision is not waiting for review.");
  const written = notes.filter((note) => note.text.trim()).map((note) => ({ ...note, text: note.text.trim() }));
  if (written.length > 0) {
    db.prepare("INSERT INTO page_notes (run_id, stage, revision, route, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(run_id, stage, revision, route) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at").run(runId, stage, revision, route, JSON.stringify(written), iso());
  } else {
    db.prepare("DELETE FROM page_notes WHERE run_id = ? AND stage = ? AND revision = ? AND route = ?").run(runId, stage, revision, route);
  }
  touch(runId);
}

/** Saves one concept's note on the revision waiting for review; an empty note clears it. Survives refresh and is sent with the decision. */
export function saveConceptNote(runId: string, stage: RebuildStageId, revision: number, concept: string, note: string): void {
  if (stage !== "hero" || !(HERO_CONCEPTS as readonly string[]).includes(concept)) throw new RebuildError("Only the hero concepts take notes.", 422);
  const db = rebuildDatabase();
  const row = db.prepare("SELECT status, revision FROM stages WHERE run_id = ? AND stage = ?").get(runId, stage) as { status: RebuildStageStatus; revision: number } | undefined;
  if (!row) throw new RebuildError("That rebuild does not exist.", 404);
  if (row.revision !== revision) throw new RebuildError(`Revision ${revision} is not the latest. Review revision ${row.revision} instead.`);
  if (row.status !== "awaiting_approval") throw new RebuildError("This revision is not waiting for review.");
  if (note.trim()) {
    db.prepare("INSERT INTO concept_notes (run_id, stage, revision, concept, note, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(run_id, stage, revision, concept) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at").run(runId, stage, revision, concept, note.trim(), iso());
  } else {
    db.prepare("DELETE FROM concept_notes WHERE run_id = ? AND stage = ? AND revision = ? AND concept = ?").run(runId, stage, revision, concept);
  }
  touch(runId);
}

/** The latest change request on a stage, for the worker making the next revision. */
/** How many credits this run's concepts may spend on imagery. Takes effect the next time concepts are made. */
export function setArtBudget(runId: string, credits: number): void {
  rebuildDatabase().prepare("UPDATE runs SET art_budget = ?, updated_at = ? WHERE id = ?").run(credits, iso(), runId);
}

/** Adds to what this run has spent on imagery. */
export function addArtSpent(runId: string, credits: number): void {
  rebuildDatabase().prepare("UPDATE runs SET art_spent = art_spent + ?, updated_at = ? WHERE id = ?").run(credits, iso(), runId);
}

export function openChangeRequest(runId: string, stage: RebuildStageId): RebuildDecision | undefined {
  const latest = readRun(runId).decisions.filter((decision) => decision.stage === stage).at(-1);
  return latest?.decision === "changes_requested" ? latest : undefined;
}

/**
 * After a restart, a stage left in progress has no worker. Once its lease
 * runs out it is marked blocked, with its reports intact, for a person to retry.
 */
export function recoverAbandonedStages(options: { atStartup?: boolean } = {}): number {
  const db = rebuildDatabase();
  // At startup no worker of this server can be alive yet, so every in-progress stage is abandoned.
  const cutoff = options.atStartup ? Number.MAX_SAFE_INTEGER : rebuildClock.now();
  const stale = db.prepare("SELECT run_id, stage FROM stages WHERE status = 'in_progress' AND (lease_until IS NULL OR lease_until < ?)").all(cutoff) as unknown as { run_id: string; stage: RebuildStageId }[];
  for (const row of stale) blockStage(row.run_id, row.stage, undefined, "Interrupted before it finished (AgentOS stopped or the worker went quiet). Retry to continue; nothing already saved is lost.");
  return stale.length;
}
