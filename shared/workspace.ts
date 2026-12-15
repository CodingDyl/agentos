import { z } from "zod";

/**
 * Workspaces: the presentation layer over projects.
 *
 * A workspace is a meaningful area of work — a product, a business, a client,
 * a personal area — with goals, information, tasks and activity. It is not
 * necessarily a code repository. On disk it is still an AgentOS project: the
 * same `projects/<slug>/` directory and the same five files. Only what the
 * interface shows changes with the type.
 *
 * Nothing here imports from `agentos-types`, which imports from here.
 */

export const WorkspaceTypeSchema = z.enum([
  "product",
  "business",
  "client",
  "software",
  "personal",
  "research",
  "general",
]);

export const WorkspaceModuleSchema = z.enum([
  "tasks",
  "roadmap",
  "documents",
  "creative",
  "repository",
  "decisions",
  "activity",
  "agents",
  "clients",
  "seo",
  "database",
  "rebuild",
  "site",
  "motion",
  "dev",
  "structure",
  "startup",
  "ship",
  "start",
]);

export type WorkspaceType = z.infer<typeof WorkspaceTypeSchema>;
export type WorkspaceModule = z.infer<typeof WorkspaceModuleSchema>;

export const WORKSPACE_TYPES = WorkspaceTypeSchema.options;
export const WORKSPACE_MODULES = WorkspaceModuleSchema.options;

export const WORKSPACE_TYPE_LABELS: Record<WorkspaceType, string> = {
  product: "Product",
  business: "Business",
  client: "Client",
  software: "Software",
  personal: "Personal",
  research: "Research",
  general: "General",
};

export const WORKSPACE_TYPE_DESCRIPTIONS: Record<WorkspaceType, string> = {
  product: "Something being built for users, with a roadmap.",
  business: "A company or line of work: clients, delivery, revenue.",
  client: "Work delivered for one client, against milestones.",
  software: "A codebase first. Repository and agents up front.",
  personal: "Admin, health, money: life outside the work.",
  research: "Questions being investigated and what was found.",
  general: "Anything else. The full set, without assumptions.",
};

/**
 * The tabs each type starts with, in order.
 *
 * Configured modules replace this list wholesale. Anything not in it is still
 * reachable from More — a default hides a module, it never removes one.
 */
export const DEFAULT_WORKSPACE_MODULES: Record<WorkspaceType, readonly WorkspaceModule[]> = {
  product: ["tasks", "roadmap", "documents", "creative", "ship", "decisions", "activity"],
  business: ["tasks", "roadmap", "documents", "clients", "creative", "ship", "decisions", "activity"],
  client: ["tasks", "roadmap", "documents", "creative", "ship", "decisions", "activity"],
  software: ["tasks", "roadmap", "documents", "repository", "ship", "decisions", "activity", "agents"],
  personal: ["tasks", "documents", "ship", "decisions", "activity"],
  research: ["tasks", "documents", "ship", "decisions", "activity"],
  general: ["tasks", "roadmap", "documents", "creative", "ship", "decisions", "activity"],
};

export const WORKSPACE_MODULE_LABELS: Record<WorkspaceModule, string> = {
  tasks: "Tasks",
  roadmap: "Roadmap",
  documents: "Documents",
  creative: "Creative",
  repository: "Repository",
  decisions: "Decisions",
  activity: "Activity",
  agents: "Agents",
  clients: "Clients",
  seo: "SEO",
  database: "Database",
  rebuild: "Website rebuild",
  site: "Site",
  motion: "Motion Design",
  dev: "Dev server",
  structure: "Structure",
  startup: "Startup",
  ship: "Ship",
  start: "Start",
};

/** The label a module's tab carries in a workspace of this type. */
export function moduleLabel(module: WorkspaceModule, type: WorkspaceType): string {
  // A client engagement is delivered against milestones; "roadmap" is a product word.
  if (module === "roadmap" && type === "client") return "Milestones";
  return WORKSPACE_MODULE_LABELS[module];
}

/**
 * Portfolio `Type:` labels that name a workspace type exactly.
 *
 * Exact only, by decision: "Agency / Client Work" could be a business or a
 * client, and "AI SaaS" could be a product or software. Those stay `general`
 * until the operator says otherwise in Settings.
 */
const EXACT_TYPE_LABELS: Record<string, WorkspaceType> = {
  product: "product",
  business: "business",
  client: "client",
  "client work": "client",
  software: "software",
  personal: "personal",
  research: "research",
  general: "general",
};

export function deriveWorkspaceType(portfolioType: string | undefined): WorkspaceType {
  const key = portfolioType?.trim().toLowerCase().replace(/\s+/g, " ") ?? "";
  return EXACT_TYPE_LABELS[key] ?? "general";
}

/** The configured type when there is one, otherwise the exact-match derivation. */
export function resolveWorkspaceType(
  configured: WorkspaceType | undefined,
  portfolioType: string | undefined,
): WorkspaceType {
  return configured ?? deriveWorkspaceType(portfolioType);
}

export interface WorkspaceTabs {
  /** Shown as tabs, in order. Overview is implied and always first. */
  primary: WorkspaceModule[];
  /** Everything else, one click away under More. */
  more: WorkspaceModule[];
}

/**
 * Which modules a workspace shows as tabs and which sit under More.
 *
 * `hasRepository` lets a linked repository earn a tab in a workspace whose
 * type would not show one by default — a client site with a repo, say —
 * without the operator having to configure modules for it.
 */
export function resolveWorkspaceTabs(input: {
  type: WorkspaceType;
  configured?: readonly WorkspaceModule[];
  hasRepository?: boolean;
  /** A linked database earns its tab the same way a linked repository does. */
  hasDatabase?: boolean;
  /** A linked Vercel project earns the Site tab: the live site, framed, with its deployment health. */
  hasSite?: boolean;
  /** A client website rebuild earns the first tab: while one is running, it is the work. */
  hasRebuild?: boolean;
  /** A Motion Design run earns its tab the same way a rebuild does. */
  hasMotion?: boolean;
  hasStartup?: boolean;
  /** A project created from a kind and a stack keeps its Start tab: the stack, references and storyboards. */
  hasStart?: boolean;
}): WorkspaceTabs {
  const configured = input.configured && input.configured.length > 0 ? input.configured : undefined;
  const primary = [...(configured ?? DEFAULT_WORKSPACE_MODULES[input.type])];

  if (!configured && input.hasRepository && !primary.includes("repository")) {
    const at = primary.indexOf("decisions");
    primary.splice(at === -1 ? primary.length : at, 0, "repository");
  }

  // A local repository can usually be run, so it earns the Dev server tab right after Repository.
  if (!configured && input.hasRepository && !primary.includes("dev")) {
    primary.splice(primary.indexOf("repository") + 1, 0, "dev");
  }

  // A local repository can be mapped, so it earns the Structure tab next to them.
  if (!configured && input.hasRepository && !primary.includes("structure")) {
    primary.splice(primary.indexOf("dev") + 1, 0, "structure");
  }

  if (!configured && input.hasDatabase && !primary.includes("database")) {
    const at = primary.indexOf("decisions");
    primary.splice(at === -1 ? primary.length : at, 0, "database");
  }

  if (!configured && input.hasSite && !primary.includes("site")) {
    const at = primary.indexOf("decisions");
    primary.splice(at === -1 ? primary.length : at, 0, "site");
  }

  if (input.hasRebuild && !primary.includes("rebuild")) primary.unshift("rebuild");
  if (input.hasMotion && !primary.includes("motion")) primary.unshift("motion");
  // A workspace that graduated from a venture leads with where it came from.
  if (input.hasStartup && !primary.includes("startup")) primary.unshift("startup");
  if (input.hasStart && !primary.includes("start")) primary.unshift("start");
  // Every workspace can finish a generated project here — a Motion Design
  // site, a rebuild — so Ship is never left under More or
  // dropped by a custom module list. It follows the run that produced the code.
  if (!primary.includes("ship")) {
    const after = Math.max(primary.indexOf("motion"), primary.indexOf("rebuild"));
    const decisions = primary.indexOf("decisions");
    primary.splice(after >= 0 ? after + 1 : decisions === -1 ? primary.length : decisions, 0, "ship");
  }
  // Without a rebuild or Motion Design run there is nothing to show, so those
  // tabs are not offered under More either.
  const withoutEmpty = primary.filter(
    (module) => (module !== "rebuild" || input.hasRebuild) && (module !== "motion" || input.hasMotion) && (module !== "startup" || input.hasStartup) && (module !== "start" || input.hasStart),
  );

  const unique = withoutEmpty.filter((module, index) => withoutEmpty.indexOf(module) === index);
  const more = WORKSPACE_MODULES.filter(
    (module) =>
      !unique.includes(module) && (module !== "rebuild" || input.hasRebuild) && (module !== "motion" || input.hasMotion) && (module !== "startup" || input.hasStartup) && (module !== "start" || input.hasStart),
  );

  return { primary: unique, more };
}

/** Tolerant parse of a `Modules:` line: unknown words are dropped, not fatal. */
export function parseModuleList(value: string | undefined): WorkspaceModule[] {
  if (!value) return [];

  const aliases: Record<string, WorkspaceModule> = { designs: "creative", milestones: "roadmap", repo: "repository", db: "database", supabase: "database", website: "site", vercel: "site", "motion-design": "motion", "dev-server": "dev", server: "dev", graph: "structure", graphify: "structure", publish: "ship", deploy: "ship" };
  const modules = value
    .split(/[,;]/)
    .map((word) => word.trim().toLowerCase())
    .map((word) => aliases[word] ?? word)
    .filter((word): word is WorkspaceModule => (WORKSPACE_MODULES as readonly string[]).includes(word));

  return modules.filter((module, index) => modules.indexOf(module) === index);
}
