import type { Page, Route } from "@playwright/test";

/**
 * Hand-built website rebuild runs for the browser tests. A real run is made by
 * workers (and starts them), so these are served at the network layer: the page
 * is the real one, the run is not. Nothing here writes to the data adapter.
 */

type Json = Record<string, unknown>;
const NOW = "2026-12-15T09:00:00.000Z";

export const stage = (id: string, status: string, extra: Json = {}): Json => ({ id, status, attempts: 1, revision: status === "not_started" ? 0 : 1, ...extra });

/** The stages of a run: `old` is one from before storyboards. */
export function stages(current: "storyboard" | "hero" | "done-through-hero" | "functions-approved" | "working", old = false): Json[] {
  const done = (id: string, extra: Json = {}) => stage(id, "complete", { approvedRevision: 1, ...extra });
  const front = [stage("workspace", "complete"), stage("capture", "complete"), stage("research", "complete")];
  if (current === "storyboard") return [...front, stage("storyboard", "awaiting_approval"), stage("hero", "not_started"), stage("build", "not_started"), stage("functions", "not_started"), stage("preview", "not_started")];
  const board = old ? [] : [done("storyboard")];
  if (current === "hero") return [...front, ...board, stage("hero", "awaiting_approval"), stage("build", "not_started"), stage("functions", "not_started"), stage("preview", "not_started")];
  if (current === "working") return [...front, ...board, stage("hero", "in_progress", { activity: "Drawing the concepts" }), stage("build", "not_started"), stage("functions", "not_started"), stage("preview", "not_started")];
  if (current === "functions-approved") return [...front, ...board, done("hero"), done("build"), done("functions"), stage("preview", "in_progress")];
  return [...front, ...board, done("hero"), stage("build", "not_started"), stage("functions", "not_started"), stage("preview", "not_started")];
}

export const boardArtifacts = (revision = 1): Json[] =>
  ["board-a", "board-b", "board-c"].flatMap((id) =>
    (["desktop", "mobile"] as const).map((viewport) => ({ id: `${id}-${viewport}-${revision}`, stage: "storyboard", media: "image", title: `${id} (${viewport})`, path: `design/${id}-${viewport}.svg`, href: `/e2e-boards/${id}-${viewport}-r${revision}.svg`, revision, createdAt: NOW })),
  );

export function makeRun(id: string, parts: Json = {}): Json {
  return {
    id,
    prospectId: `prospect-${id}`,
    company: "Fixture Joinery",
    companySlug: "fixture-joinery",
    websiteUrl: "https://fixture-joinery.example",
    targetMarket: "Homeowners",
    location: "Leeds",
    conversionGoal: "Get in touch",
    requiredFunctions: ["contact_form"],
    buildMode: "website",
    referenceAssetIds: [],
    designTemplate: "DESIGN.md",
    workerPlan: { research: ["gemini"], hero: ["claude-code"], build: ["claude-code"], functions: ["codex"], review: ["codex"] },
    skillId: "agentos-website-to-preview",
    skillVersion: "1",
    workspaceSlug: "fixture-joinery",
    createdAt: NOW,
    updatedAt: NOW,
    stages: stages("storyboard"),
    artifacts: [],
    revisions: [],
    decisions: [],
    events: [{ id: 1, at: NOW, level: "info", message: "Rebuild started." }],
    ...parts,
  };
}

/** A tall sketch with a label, so screenshots show which board and width is which. */
function sketch(label: string, width: number, height: number, hue: number): string {
  const blocks = Array.from({ length: 6 }, (_, i) => `<rect x="${width * 0.08}" y="${height * (0.1 + i * 0.15)}" width="${width * 0.84}" height="${height * 0.11}" fill="hsl(${hue} 15% ${86 - i * 3}%)" stroke="#888" stroke-dasharray="6 4"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#f4f1ea"/>${blocks}<text x="${width / 2}" y="${height * 0.06}" font-family="sans-serif" font-size="${width / 22}" text-anchor="middle" fill="#333">${label}</text></svg>`;
}

/** Serves the sketches the boards point at. */
export async function serveBoards(page: Page): Promise<void> {
  await page.route("**/e2e-boards/*.svg", (route: Route) => {
    const name = /e2e-boards\/(board-[a-c])-(desktop|mobile)/.exec(route.request().url());
    const [, board = "board-a", viewport = "desktop"] = name ?? [];
    const desktop = viewport === "desktop";
    void route.fulfill({ contentType: "image/svg+xml", body: sketch(`${board} ${viewport}`, desktop ? 1440 : 390, desktop ? 2600 : 1700, board.charCodeAt(6) * 30) });
  });
}

/** Serves one run at its address and records what the page sends to it. */
export async function serveRun(page: Page, getRun: () => Json, onPost: (path: string, body: Json) => Json | undefined): Promise<void> {
  const run = getRun();
  await page.route(`**/api/rebuilds/${String(run.id)}**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(`/api/rebuilds/${String(run.id)}`, "");
    if (request.method() === "POST") {
      const body = (request.postDataJSON() ?? {}) as Json;
      const next = onPost(path, body);
      await route.fulfill({ json: next ?? getRun() });
      return;
    }
    if (path === "") await route.fulfill({ json: getRun() });
    else await route.fallback();
  });
}
