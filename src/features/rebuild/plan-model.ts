import type { BuildMode, RebuildFunction, RebuildRun, RebuildStageId } from "@shared/website-rebuild-types";

/** The longest software brief the server accepts. */
export const SOFTWARE_BRIEF_MAX = 8000;
/** The count turns into a warning this close to the limit. */
export const SOFTWARE_BRIEF_WARN_AT = 7000;

/** The id of the prompt box, so a form can move focus to it when it is empty. */
export const softwareBriefId = (id: string) => `${id}-software-brief`;

/** The three ways to build, in the order they are offered, each with the one line that tells them apart. */
export const BUILD_MODES: readonly { value: BuildMode; label: string; line: string }[] = [
  { value: "website", label: "Plain website", line: "Pages, copy and the usual features such as a contact form or a blog." },
  { value: "website_crm", label: "Website with CRM, quotes or bookings", line: "The same website, plus an admin portal inside it for the business to run day to day." },
  { value: "software", label: "Full software from your own prompt", line: "You describe the product in your own words, and it is built inside the same site." },
];

/** Features that can be ticked, per mode. Software has none: the prompt is the brief. */
export const FEATURE_OPTIONS: Record<"website" | "website_crm", readonly RebuildFunction[]> = {
  website: ["contact_form", "blog", "booking", "newsletter", "ecommerce"],
  website_crm: ["contact_form", "blog", "booking", "newsletter", "ecommerce", "crm", "quotes"],
};

const FEATURE_DEFAULTS: Record<"website" | "website_crm", RebuildFunction[]> = {
  website: ["contact_form"],
  website_crm: ["contact_form", "crm", "quotes", "booking"],
};

/**
 * Everything the plan fields hold. Each mode keeps its own ticks and the
 * prompt is kept apart, so switching mode and back loses nothing.
 */
export interface PlanState {
  mode: BuildMode;
  features: Record<"website" | "website_crm", RebuildFunction[]>;
  softwareBrief: string;
  referenceAssetIds: string[];
}

export function defaultPlan(): PlanState {
  return { mode: "website", features: { website: [...FEATURE_DEFAULTS.website], website_crm: [...FEATURE_DEFAULTS.website_crm] }, softwareBrief: "", referenceAssetIds: [] };
}

/** The plan an existing run has now, for the editor. Modes the run is not in start from their defaults. */
export function planFromRun(run: Pick<RebuildRun, "buildMode" | "requiredFunctions" | "softwareBrief" | "referenceAssetIds">): PlanState {
  const plan = defaultPlan();
  plan.mode = run.buildMode;
  if (run.buildMode !== "software") plan.features[run.buildMode] = run.requiredFunctions.filter((value) => FEATURE_OPTIONS[run.buildMode as "website" | "website_crm"].includes(value));
  plan.softwareBrief = run.softwareBrief ?? "";
  plan.referenceAssetIds = [...run.referenceAssetIds];
  return plan;
}

/** What the person has to fix before this plan can be sent, or undefined. Shown next to the prompt. */
export function planProblem(plan: PlanState): string | undefined {
  if (plan.mode === "software" && !plan.softwareBrief.trim()) return "Describe the software you want built.";
  return undefined;
}

/**
 * The plan fields as the server takes them. Only what belongs to the chosen
 * mode goes out: a prompt typed under Software is not sent for a website, and
 * ticks from another mode are not sent for software.
 */
export function planValues(plan: PlanState): { buildMode: BuildMode; requiredFunctions: RebuildFunction[]; referenceAssetIds: string[]; softwareBrief?: string } {
  const base = { buildMode: plan.mode, referenceAssetIds: plan.referenceAssetIds };
  if (plan.mode === "software") return { ...base, requiredFunctions: [], softwareBrief: plan.softwareBrief.trim() };
  const allowed = FEATURE_OPTIONS[plan.mode];
  return { ...base, requiredFunctions: plan.features[plan.mode].filter((value) => allowed.includes(value)) };
}

/** The prompt's character count, and whether it is close enough to the limit to warn. */
export function briefCount(text: string): { used: number; label: string; near: boolean } {
  const used = text.length;
  return { used, label: `${used.toLocaleString("en")} of ${SOFTWARE_BRIEF_MAX.toLocaleString("en")} characters`, near: used >= SOFTWARE_BRIEF_WARN_AT };
}

/** Whether the run's plan can be changed now, and whether it can be moved into the storyboard stage. Mirrors what the server refuses, so the page says why instead of failing. */
export function planChangeState(run: Pick<RebuildRun, "stages">): { allowed: boolean; reason?: string; canStartStoryboards: boolean; storyboardReason?: string } {
  const stage = (id: RebuildStageId) => run.stages.find((entry) => entry.id === id);
  const working = run.stages.some((entry) => entry.status === "in_progress");
  const functions = stage("functions");
  const approved = functions?.status === "complete" && functions.approvedRevision !== undefined;
  const allowed = !working && !approved;
  const reason = working ? "A stage is working right now. Wait for it to finish, then change the plan." : approved ? "The features are already approved, so the plan can no longer change." : undefined;
  if (stage("storyboard")) return { allowed, reason, canStartStoryboards: false };
  const storyboardReason = stage("research")?.status !== "complete" ? "Research has to finish before storyboards can start." : stage("hero")?.status === "complete" ? "The hero is already approved, so storyboards can no longer come before it." : undefined;
  return { allowed, reason, canStartStoryboards: allowed && !storyboardReason, storyboardReason };
}
