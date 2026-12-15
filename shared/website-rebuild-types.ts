import { z } from "zod";
import { WorkerIdSchema } from "./worker-ids";

/**
 * A client website rebuild: from the prospect's current site to a Vercel
 * preview, in eight stages, with a person approving the deliverable at four
 * checkpoints.
 *
 * Approval is always of one specific revision. A newer revision of an
 * approved deliverable is unapproved until someone looks at it, and the
 * stages that depend on it wait.
 */

export const REBUILD_SKILL_ID = "agentos-website-to-preview";

export const RebuildStageIdSchema = z.enum(["workspace", "capture", "research", "storyboard", "hero", "build", "functions", "preview"]);
export type RebuildStageId = z.infer<typeof RebuildStageIdSchema>;

export const REBUILD_STAGES: readonly { id: RebuildStageId; title: string; detail: string; gate: boolean }[] = [
  { id: "workspace", title: "Workspace", detail: "Create or reuse the client's workspace and start tracking.", gate: false },
  { id: "capture", title: "Website capture", detail: "Read the current site's pages, content, navigation, CTAs and forms.", gate: false },
  { id: "research", title: "Research and Hermes", detail: "Five competitors, five improvements, and a Hermes analysis of the current site.", gate: false },
  { id: "storyboard", title: "Storyboards", detail: "Three low-fidelity storyboards of the whole site, one per direction. Pick one before any hero is designed.", gate: true },
  { id: "hero", title: "Hero concepts", detail: "Three unique heroes, and only the hero, so you can judge font, style and imagery before any page is built.", gate: true },
  { id: "build", title: "Copy and structure", detail: "The chosen design, sitemap, page copy, navigation and responsive layouts.", gate: true },
  { id: "functions", title: "Functional components", detail: "Every selected feature built and working, on sample data in demo mode until its accounts are connected, with every journey tested.", gate: true },
  { id: "preview", title: "Vercel preview", detail: "Deploy the approved revision and check a signed-out visitor can use it.", gate: false },
];

/** Each stage waits for the one before it. A gated stage also waits for its own approval before the next starts. */
export const STAGE_ORDER: readonly RebuildStageId[] = REBUILD_STAGES.map((stage) => stage.id);
export const GATED_STAGES: ReadonlySet<RebuildStageId> = new Set(REBUILD_STAGES.filter((stage) => stage.gate).map((stage) => stage.id));

export const RebuildStageStatusSchema = z.enum(["not_started", "in_progress", "awaiting_approval", "blocked", "complete"]);
export type RebuildStageStatus = z.infer<typeof RebuildStageStatusSchema>;

export const RebuildFunctionSchema = z.enum(["contact_form", "blog", "booking", "newsletter", "ecommerce", "crm", "quotes"]);
export type RebuildFunction = z.infer<typeof RebuildFunctionSchema>;
export const REBUILD_FUNCTION_LABEL: Record<RebuildFunction, string> = {
  contact_form: "Contact form",
  blog: "Blog",
  booking: "Bookings",
  newsletter: "Newsletter sign-up",
  ecommerce: "Online shop",
  crm: "CRM",
  quotes: "Quotes",
};

/** What is being built: a plain website, a website with an admin portal (CRM, quotes, bookings), or full software from a written brief. */
export const BuildModeSchema = z.enum(["website", "website_crm", "software"]);
export type BuildMode = z.infer<typeof BuildModeSchema>;
export const BUILD_MODE_LABEL: Record<BuildMode, string> = {
  website: "Website",
  website_crm: "Website with CRM, quotes or bookings",
  software: "Full software",
};

/** The three storyboard options' ids. */
export const STORYBOARD_IDS = ["board-a", "board-b", "board-c"] as const;
export type StoryboardId = (typeof STORYBOARD_IDS)[number];
/** The visitor journey each storyboard takes, fixed so the three always differ. */
export const STORYBOARD_NAME: Record<StoryboardId, string> = { "board-a": "Shortest path", "board-b": "Proof first", "board-c": "Guided" };

/**
 * Which worker does each stage's work, first choice first. Several workers
 * so subscriptions (Claude Code, Codex, Gemini) carry the heavy stages and
 * paid API calls are the fallback, not the default.
 */
export const RebuildWorkerPlanSchema = z.object({
  research: z.array(WorkerIdSchema).min(1),
  hero: z.array(WorkerIdSchema).min(1),
  build: z.array(WorkerIdSchema).min(1),
  functions: z.array(WorkerIdSchema).min(1),
  /** A second model reads the build before each checkpoint. Empty skips it. */
  review: z.array(WorkerIdSchema).default(["codex"]),
});
export type RebuildWorkerPlan = z.infer<typeof RebuildWorkerPlanSchema>;

export const DEFAULT_WORKER_PLAN: RebuildWorkerPlan = {
  // Grok Bot is started by hand, so it is last and only used when you choose it (Try another worker).
  // Claude Code is not on this list: its jobs are denied WebFetch and WebSearch, so it cannot cite live pages.
  research: ["hermes-worker", "gemini", "grok-bot"],
  hero: ["claude-code", "codex", "claude"],
  build: ["claude-code", "codex", "claude"],
  functions: ["codex", "claude-code", "claude"],
  review: ["codex"],
};

/** The three hero concepts' folder names in the client repo. */
export const HERO_CONCEPT_IDS = ["concept-a", "concept-b", "concept-c"] as const;
export const HERO_CONCEPTS = HERO_CONCEPT_IDS;

const Text = (max: number) => z.string().trim().min(1).max(max);

export const RebuildStartObjectSchema = z
  .object({
    prospectId: z.string().min(1).max(200),
    company: Text(120),
    /** Empty when they have no website: the capture stage is then skipped. */
    websiteUrl: z.union([z.literal(""), z.string().trim().url().max(500).regex(/^https?:\/\//, "The website must start with http:// or https://")]).default(""),
    targetMarket: Text(200),
    location: Text(120),
    conversionGoal: Text(200),
    requiredFunctions: z.array(RebuildFunctionSchema).max(7).default([]),
    buildMode: BuildModeSchema.default("website"),
    /** What the software should do, in the owner's words. Required for `software`. */
    softwareBrief: z.string().trim().max(8000).optional(),
    /** Taste Vault asset ids the workers should see. Attached to the workspace when it is made. */
    referenceAssetIds: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
    /** Vault- or repo-relative path to the DESIGN.md whose structure the concepts follow. */
    designTemplate: z.string().trim().min(1).max(300).default("DESIGN.md"),
    workerPlan: RebuildWorkerPlanSchema.optional(),
  })
  .strict();

/** Software is built from the owner's own words, so it needs a brief. Applied after any `.omit`/`.extend` of the object schema. */
export const softwareHasBrief = (input: { buildMode: BuildMode; softwareBrief?: string }): boolean => input.buildMode !== "software" || Boolean(input.softwareBrief?.trim());
export const SOFTWARE_BRIEF_ERROR = { message: "Describe the software you want built.", path: ["softwareBrief"] };

export const RebuildStartSchema = RebuildStartObjectSchema.refine(softwareHasBrief, SOFTWARE_BRIEF_ERROR);

/** Changes what an existing run builds. `startStoryboards` adds the storyboard stage to a run that began without one. */
export const RebuildPlanInputSchema = RebuildStartObjectSchema.pick({ buildMode: true, softwareBrief: true, requiredFunctions: true, referenceAssetIds: true })
  .extend({ startStoryboards: z.boolean().default(false) })
  .strict()
  .refine(softwareHasBrief, SOFTWARE_BRIEF_ERROR);
export type RebuildPlanInput = z.input<typeof RebuildPlanInputSchema>;
export type RebuildStartInput = z.input<typeof RebuildStartSchema>;

export const RebuildArtifactSchema = z.object({
  id: z.string(),
  stage: RebuildStageIdSchema,
  /** `image` artifacts are screenshots, served by the rebuild API. */
  media: z.enum(["document", "image"]).default("document"),
  title: z.string(),
  /** Vault-relative path; the workspace's Documents tab opens it. */
  path: z.string(),
  href: z.string(),
  revision: z.number().int().positive(),
  /** SHA-256 of an image's bytes, so two revisions' screenshots can be told apart without downloading them. */
  digest: z.string().optional(),
  createdAt: z.string(),
});

/** What the second-opinion reviewer concluded about a revision, read from its review. */
export const ReviewVerdictSchema = z.object({
  /** null when the review gave no clear verdict. */
  ready: z.boolean().nullable(),
  blockers: z.number().int().nonnegative(),
  majors: z.number().int().nonnegative(),
  minors: z.number().int().nonnegative(),
});

export const RebuildRevisionSchema = z.object({
  stage: RebuildStageIdSchema,
  revision: z.number().int().positive(),
  summary: z.string(),
  artifactIds: z.array(z.string()),
  /** The client-repo commit this revision is, for stages that change code. */
  ref: z.string().optional(),
  /** Which worker produced it, and the job that ran. */
  worker: z.string().optional(),
  jobId: z.string().optional(),
  /** The reviewer's verdict, when a second opinion ran. Blockers make approving a deliberate override. */
  review: ReviewVerdictSchema.optional(),
  createdAt: z.string(),
});

/** The baseline (the build stage) is reviewed page by page. */
export const BASELINE_STAGE: RebuildStageId = "build";
export const MAX_PAGE_NOTES_PER_ROUTE = 20;
/** A sitemap route: the same shape `routesFrom` accepts. */
export const RebuildRouteSchema = z.string().max(200).regex(/^\/[A-Za-z0-9\-._~/]*$/, "That is not a page route.").refine((route) => !route.includes(".."), "That is not a page route.");

/** One note on one page; pinned to a spot on the full-page snapshot when `x` and `y` are set. */
export const PageNoteSchema = z
  .object({
    id: z.string().min(1).max(60),
    text: z.string().trim().min(1).max(2000),
    /** Which snapshot the pin was placed on. */
    viewport: z.enum(["desktop", "mobile"]),
    /** Percent of the snapshot's width and height, 0 to 100. */
    x: z.number().min(0).max(100).optional(),
    y: z.number().min(0).max(100).optional(),
    /** The section the reviewer says it is about, e.g. "Our services". */
    section: z.string().trim().max(120).optional(),
  })
  .strict()
  .refine((note) => (note.x === undefined) === (note.y === undefined), "A pin needs both x and y.");
export type PageNote = z.infer<typeof PageNoteSchema>;
export const PageNotesByRouteSchema = z.record(RebuildRouteSchema, z.array(PageNoteSchema).max(MAX_PAGE_NOTES_PER_ROUTE));
export type PageNotesByRoute = z.infer<typeof PageNotesByRouteSchema>;

export const RebuildDecisionSchema = z.object({
  id: z.string(),
  stage: RebuildStageIdSchema,
  revision: z.number().int().positive(),
  decision: z.enum(["approved", "changes_requested"]),
  note: z.string().optional(),
  /** For the hero checkpoint: the concept chosen. For the storyboard checkpoint: the storyboard chosen. */
  choice: z.string().optional(),
  /** For the hero checkpoint: what the person wrote on each concept, keyed by concept id. */
  conceptNotes: z.record(z.string(), z.string()).optional(),
  /** For the baseline checkpoint: what the person wrote on each page, keyed by route. */
  pageNotes: PageNotesByRouteSchema.optional(),
  at: z.string(),
});

/** A note a person left on one hero concept of one revision, saved before they decide. */
export const RebuildConceptNoteSchema = z.object({
  stage: RebuildStageIdSchema,
  revision: z.number().int().positive(),
  concept: z.string(),
  note: z.string(),
});

/** The notes a person has written on one page of a revision, saved before they decide. */
export const RebuildPageNotesSchema = z.object({
  stage: RebuildStageIdSchema,
  revision: z.number().int().positive(),
  route: z.string(),
  notes: z.array(PageNoteSchema),
});

export const RebuildEventSchema = z.object({
  id: z.number().int(),
  stage: RebuildStageIdSchema.optional(),
  at: z.string(),
  level: z.enum(["info", "warning", "error"]),
  message: z.string(),
});

export const RebuildStageSchema = z.object({
  id: RebuildStageIdSchema,
  status: RebuildStageStatusSchema,
  /** What is happening now, while in progress. */
  activity: z.string().optional(),
  /** Why it cannot continue, and what would unblock it. */
  blocker: z.string().optional(),
  attempts: z.number().int().nonnegative(),
  /** The latest revision of this stage's deliverable, once there is one. */
  revision: z.number().int().nonnegative(),
  /** The revision a person approved, for gated stages. */
  approvedRevision: z.number().int().positive().optional(),
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  /** The worker job this stage is waiting on, so a retry resumes it instead of starting another. */
  jobId: z.string().optional(),
  /** A worker the person picked for this stage, used instead of the plan's order until they pick again. */
  workerOverride: WorkerIdSchema.optional(),
});

/**
 * The prospect's own branding, read from their current site at capture:
 * logos, photos, colours and fonts. The concepts and the build use it so the
 * new site looks like *their* business, not a template.
 *
 * Images are stored in the workspace as image artifacts. Every asset can be
 * left out (`include: false`) before the hero stage seeds `brand/` into the
 * client repo. SVG and ICO files never get this far: capture rasterises them
 * to PNG, so no client-supplied markup reaches a worker, a page or Vercel.
 */
export const BrandAssetSchema = z.object({
  id: z.string(),
  kind: z.enum(["logo", "photo"]),
  /** The image artifact that holds the file. */
  artifactId: z.string(),
  /** Vault-relative path of the stored file. */
  path: z.string(),
  /** Where it was found on the client's site. */
  sourceUrl: z.string(),
  alt: z.string().optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  include: z.boolean().default(true),
});

export const BrandColorRoleSchema = z.enum(["background", "text", "heading", "header", "accent", "link"]);
export const BrandColorSchema = z.object({
  hex: z.string().regex(/^#[0-9a-f]{6}$/),
  role: BrandColorRoleSchema,
  /** How many sampled elements used it: a rough measure of how much it matters. */
  weight: z.number().int().positive(),
});

export const BrandFontSchema = z.object({
  /** A family name only: it is written into a worker's brief, so nothing that reads as markup or an instruction. */
  family: z.string().trim().min(1).max(60).regex(/^[\p{L}\p{N} _.-]+$/u, "A font name may use letters, numbers, spaces, dots, dashes and underscores."),
  role: z.enum(["body", "heading"]),
});

export const BrandKitSchema = z.object({
  capturedAt: z.string(),
  /** `capture` until a person changes it. */
  source: z.enum(["capture", "edited"]).default("capture"),
  assets: z.array(BrandAssetSchema),
  colors: z.array(BrandColorSchema),
  fonts: z.array(BrandFontSchema),
});

/** What a person may change on the kit: which images are used, in what order, and the colours and fonts. */
export const BrandKitEditSchema = z
  .object({
    /** Every kept asset's id in the order wanted; the first included logo is the primary one. */
    assets: z.array(z.object({ id: z.string().min(1).max(80), include: z.boolean() }).strict()).max(60),
    /** Assets to take out of the kit for good. Kept and removed together must name every asset. */
    removed: z.array(z.string().min(1).max(80)).max(60).default([]),
    colors: z.array(BrandColorSchema.omit({ weight: true }).strict()).max(12),
    fonts: z.array(BrandFontSchema.strict()).max(6),
  })
  .strict();
export type BrandKitEdit = z.infer<typeof BrandKitEditSchema>;

export const MAX_BRAND_ASSETS = 40;
export const BrandUploadKindSchema = z.enum(["logo", "photo"]);

export type BrandAsset = z.infer<typeof BrandAssetSchema>;
export type BrandColor = z.infer<typeof BrandColorSchema>;
export type BrandFont = z.infer<typeof BrandFontSchema>;
export type BrandKit = z.infer<typeof BrandKitSchema>;

/** The rubric the design critique scores each concept against: eight criteria of five points. */
export const DESIGN_RUBRIC_MAX = 40;
export const DESIGN_RUBRIC_PASS = 32;

/**
 * Each hero concept's assigned art direction and what the critique made of
 * it. Directions are assigned per run so concepts in one niche never share
 * one while another is free; `escalated` means it is still below the bar (or
 * too close to an earlier run) after its one automatic revision.
 */
export const RebuildDesignConceptSchema = z.object({
  concept: z.enum(HERO_CONCEPT_IDS),
  direction: z.string(),
  directionName: z.string(),
  /** How the hero is built, apart from how it looks. Runs from before these axes have none. */
  compositionName: z.string().optional(),
  navName: z.string().optional(),
  motionName: z.string().optional(),
  wildcard: z.boolean(),
  score: z.number().int().min(0).max(DESIGN_RUBRIC_MAX).optional(),
  passed: z.boolean().optional(),
  autoRevised: z.boolean(),
  escalated: z.boolean(),
  reason: z.string().optional(),
});
export type RebuildDesignConcept = z.infer<typeof RebuildDesignConceptSchema>;

export const RebuildRunSchema = z.object({
  id: z.string(),
  prospectId: z.string(),
  company: z.string(),
  companySlug: z.string(),
  websiteUrl: z.string(),
  targetMarket: z.string(),
  location: z.string(),
  conversionGoal: z.string(),
  requiredFunctions: z.array(RebuildFunctionSchema),
  buildMode: BuildModeSchema.default("website"),
  softwareBrief: z.string().optional(),
  referenceAssetIds: z.array(z.string()).default([]),
  designTemplate: z.string(),
  workerPlan: RebuildWorkerPlanSchema,
  skillId: z.string(),
  /** The skill version this run follows. A newer skill never changes a run already under way. */
  skillVersion: z.string(),
  workspaceSlug: z.string().optional(),
  /** Where the client's site code lives. */
  repoPath: z.string().optional(),
  /** Why there is no captured site to work from (no website, a social page, blocked by robots.txt), when capture was skipped. */
  siteNote: z.string().optional(),
  /** The motion pass a person chose to publish, and the approved commit it was built on. The preview uses it only while that commit is still the approved one. */
  motionRef: z.string().optional(),
  motionBase: z.string().optional(),
  /** The storyboard approved before the hero stage. Runs from before storyboards have none. */
  storyboardChoice: z.string().optional(),
  /** The hero concept approved at checkpoint 1, which the build follows. */
  heroChoice: z.string().optional(),
  /** Higgsfield credits this run may spend on concept imagery. 0 means none is generated. */
  artBudget: z.number().min(0).default(0),
  /** Credits spent so far on this run's concept imagery. */
  artSpent: z.number().min(0).default(0),
  /** The client's branding from their current site, once capture has run. */
  brandKit: BrandKitSchema.optional(),
  /** `owner/name` of the client's private GitHub repo, once stage 7 made it. */
  githubRepo: z.string().optional(),
  vercelProject: z.string().optional(),
  /** The Vercel deployment being built or checked, so a retry waits on it instead of requesting another. */
  deploymentId: z.string().optional(),
  previewUrl: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  stages: z.array(RebuildStageSchema),
  artifacts: z.array(RebuildArtifactSchema),
  revisions: z.array(RebuildRevisionSchema),
  decisions: z.array(RebuildDecisionSchema),
  /** Per-concept notes on revisions, drafts included. */
  conceptNotes: z.array(RebuildConceptNoteSchema).default([]),
  /** Per-page notes on the baseline's revisions, drafts included. */
  pageNotes: z.array(RebuildPageNotesSchema).default([]),
  /** The hero concepts' art directions and critique scores. */
  designConcepts: z.array(RebuildDesignConceptSchema).default([]),
  events: z.array(RebuildEventSchema),
});

export const RebuildRunSummarySchema = RebuildRunSchema.pick({
  id: true,
  prospectId: true,
  company: true,
  workspaceSlug: true,
  previewUrl: true,
  updatedAt: true,
  stages: true,
});

export const RebuildDecisionInputSchema = z
  .object({
    revision: z.number().int().positive(),
    note: z.string().trim().max(4000).optional(),
    choice: z.string().trim().max(40).optional(),
    /** Notes keyed by concept id. */
    conceptNotes: z.partialRecord(z.enum(HERO_CONCEPT_IDS), z.string().trim().max(2000)).optional(),
    /** Notes keyed by page route. When left out, the notes already saved on this revision are used. */
    pageNotes: PageNotesByRouteSchema.optional(),
    /** Approve although the reviewer found blockers. Without it such an approval is refused. */
    overrideReview: z.boolean().optional(),
    /** Hero only: throw these concepts away and start again with new art directions, instead of revising them. */
    fresh: z.boolean().optional(),
  })
  .strict();

/** How many Higgsfield credits this run's concepts may spend on imagery. */
export const RebuildArtBudgetInputSchema = z.object({ credits: z.number().min(0).max(100) }).strict();

/** Replaces (or, when empty, clears) the notes on one page of the revision under review. */
export const RebuildPageNotesInputSchema = z
  .object({
    revision: z.number().int().positive(),
    route: RebuildRouteSchema,
    notes: z.array(PageNoteSchema).max(MAX_PAGE_NOTES_PER_ROUTE),
  })
  .strict();

/** Saves (or, when empty, clears) one concept's note on the revision under review. */
export const RebuildConceptNoteInputSchema = z
  .object({
    revision: z.number().int().positive(),
    concept: z.enum(HERO_CONCEPT_IDS),
    note: z.string().trim().max(2000),
  })
  .strict();

/** A route as a filename: `/` → `home`, `/services/electrical` → `services-electrical`. */
export function routeName(route: string): string {
  return route === "/" ? "home" : route.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 60) || "page";
}

/** The page notes that say something, in the order the pages were given. */
function writtenPageNotes(pageNotes: PageNotesByRoute | undefined): [string, PageNote[]][] {
  return Object.entries(pageNotes ?? {}).filter(([, notes]) => notes.some((note) => note.text.trim()));
}

/** A note as the worker reads it: where it was pinned, then the reviewer's words exactly as written. */
function pageNoteLine(note: PageNote): string {
  const where = [note.x !== undefined && note.y !== undefined ? `pinned on the ${note.viewport} snapshot at ${Math.round(note.x)}% across, ${Math.round(note.y)}% down` : "", note.section ? `section: ${note.section}` : ""].filter(Boolean);
  return `- ${where.length > 0 ? `(${where.join("; ")}) ` : ""}${note.text.trim()}`;
}

/** What a worker is told to change: the general note, then each concept's notes, then each page's notes verbatim. */
export function changeRequestText(decision: Pick<z.infer<typeof RebuildDecisionSchema>, "note" | "conceptNotes" | "pageNotes">): string {
  const parts: string[] = [];
  if (decision.note?.trim()) parts.push(decision.note.trim());
  const perConcept = Object.entries(decision.conceptNotes ?? {}).filter(([, note]) => note.trim());
  if (perConcept.length > 0) {
    parts.push(["Notes on individual concepts (apply each only to the concept named):", ...perConcept.map(([concept, note]) => `- ${concept}: ${note.trim()}`)].join("\n"));
  }
  const perPage = writtenPageNotes(decision.pageNotes);
  if (perPage.length > 0) {
    parts.push(
      [
        "Notes on individual pages. Apply each note only to the page named and leave every other page's content and layout unchanged. A shared component may be edited only where a noted page cannot be changed without it.",
        ...perPage.flatMap(([route, notes]) => ["", route, ...notes.filter((note) => note.text.trim()).map(pageNoteLine)]),
      ].join("\n"),
    );
  }
  return parts.join("\n\n");
}

export type RebuildArtifact = z.infer<typeof RebuildArtifactSchema>;
export type RebuildRevision = z.infer<typeof RebuildRevisionSchema>;
export type ReviewVerdict = z.infer<typeof ReviewVerdictSchema>;
export type RebuildDecision = z.infer<typeof RebuildDecisionSchema>;
export type RebuildEvent = z.infer<typeof RebuildEventSchema>;
export type RebuildStage = z.infer<typeof RebuildStageSchema>;
export type RebuildRun = z.infer<typeof RebuildRunSchema>;
export type RebuildRunSummary = z.infer<typeof RebuildRunSummarySchema>;

/** Hosts that are a profile on someone else's platform, not a website of the business's own. */
const SOCIAL_PROFILE_HOSTS: Record<string, string> = {
  "facebook.com": "Facebook",
  "fb.com": "Facebook",
  "fb.me": "Facebook",
  "instagram.com": "Instagram",
  "linkedin.com": "LinkedIn",
  "twitter.com": "X",
  "x.com": "X",
  "tiktok.com": "TikTok",
  "youtube.com": "YouTube",
  "linktr.ee": "Linktree",
  "wa.me": "WhatsApp",
  "g.page": "Google Business",
  "yelp.com": "Yelp",
};

/** `"Facebook"` for a Facebook page address, undefined for a real website (or not an address at all). */
export function socialProfilePlatform(url: string): string | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^(www|m|mobile|web|business)\./, "");
  } catch {
    return undefined;
  }
  if (host === "google.com" && /^\/maps\b/.test(new URL(url).pathname)) return "Google Maps";
  if (host === "maps.google.com" || host === "maps.app.goo.gl") return "Google Maps";
  return SOCIAL_PROFILE_HOSTS[host] ?? Object.entries(SOCIAL_PROFILE_HOSTS).find(([domain]) => host.endsWith(`.${domain}`))?.[1];
}

/** `"Total Electric (Pty) Ltd"` → `total_electric_pty_ltd`: safe in any filename. */
export function companyFileSlug(company: string): string {
  const slug = company
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return slug || "client";
}

/** The step the run is on: the first stage that is not complete. */
/** The commit a person approved last: the features revision, or the build when no features were built. */
export function approvedCommit(run: Pick<RebuildRun, "stages" | "revisions">): string | undefined {
  for (const stage of ["functions", "build"] as const) {
    const approved = run.stages.find((entry) => entry.id === stage)?.approvedRevision;
    const ref = run.revisions.find((revision) => revision.stage === stage && revision.revision === approved)?.ref;
    if (ref) return ref;
  }
  return undefined;
}

/**
 * What the preview publishes: the motion pass when a person chose to publish
 * one and it was built on the commit still approved, otherwise the approved
 * commit. A newer approval drops a stale motion pass instead of shipping it.
 */
export function previewCommit(run: Pick<RebuildRun, "stages" | "revisions" | "motionRef" | "motionBase">): string | undefined {
  const approved = approvedCommit(run);
  return run.motionRef && approved && run.motionBase === approved ? run.motionRef : approved;
}

export function currentStage(stages: readonly RebuildStage[]): RebuildStage | undefined {
  return STAGE_ORDER.map((id) => stages.find((stage) => stage.id === id)).find((stage) => stage && stage.status !== "complete");
}

/** Stages that hand their work to a worker, and what the worker must be able to do. */
export const WORKER_STAGES: Partial<Record<RebuildStageId, "research" | "code">> = {
  research: "research",
  storyboard: "code",
  hero: "code",
  build: "code",
  functions: "code",
};

export const StageWorkerOptionSchema = z.object({
  id: WorkerIdSchema,
  name: z.string(),
  available: z.boolean(),
  reason: z.string().optional(),
  /** On this stage's usual list. */
  inPlan: z.boolean(),
});
export const StageWorkerOptionsSchema = z.object({ workers: z.array(StageWorkerOptionSchema) });
export const RebuildRetryInputSchema = z.object({ worker: z.union([WorkerIdSchema, z.literal("plan")]).optional() }).strict();
export const RebuildMarkDeployedInputSchema = z.object({ deployment: z.string().trim().min(1).max(500) }).strict();
export type StageWorkerOption = z.infer<typeof StageWorkerOptionSchema>;
