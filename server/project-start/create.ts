import { ImportProjectSchema, NewProjectSchema, type FolderInspection, type NewProjectInput } from "../../shared/project-start-types";
import { PROJECT_KIND_LABEL, type ProjectKind } from "../../shared/tech-stack-types";
import type { WorkspaceType } from "../../shared/workspace";
import { createProject, toSlug } from "../agentos/mutations/projects";
import { listDirectory, readOptionalFile } from "../agentos/filesystem";
import { expandHome, samePath } from "../agentos/git";
import { parseRepositoryPath } from "../agentos/projects";
import { createProjectFolder, plannedFolder, ProjectFolderError } from "../operator/project-folder";
import { attachReferencesToWorkspace } from "../taste/taste";
import { getStack } from "../tech-stacks/store";
import { inspectFolder, resolveImportFolder } from "./folders";
import { createStart, StartError } from "./store";

/** Making the workspace, for a new project or for one that already exists. */

const TYPE: Record<ProjectKind, WorkspaceType> = { app: "product", website: "product", software: "software" };
const TYPE_LABEL = { product: "Product", software: "Software" } as const;
const typeLabel = (kind: ProjectKind) => TYPE_LABEL[TYPE[kind] as keyof typeof TYPE_LABEL];

const folderProblem = (error: unknown): never => {
  if (error instanceof ProjectFolderError) throw new StartError(error.message, 409);
  throw error;
};

export async function createNewProject(raw: NewProjectInput): Promise<{ slug: string; warnings: string[] }> {
  const input = NewProjectSchema.parse(raw);
  const stack = await getStack(input.stackId);
  if (stack.kind !== input.kind) throw new StartError(`${stack.name} is not a stack for this kind of project.`);

  // The folder is checked before anything is written and made after the
  // workspace: a refused name leaves neither an empty folder nor half a workspace.
  const slug = input.slug || toSlug(input.name);
  const repoPath = input.createFolder ? await plannedFolder(slug).catch(folderProblem) : undefined;
  const created = await createProject({
    name: input.name,
    slug,
    goal: input.brief.split("\n").find((line) => line.trim())?.trim().slice(0, 300),
    type: typeLabel(input.kind),
    state: "active",
    priority: "medium",
    repoPath,
    configuration: { workspaceType: TYPE[input.kind] },
    decisions: [{ title: `Tech stack: ${stack.name}`, body: [`${PROJECT_KIND_LABEL[input.kind]}. ${stack.summary}`, "", ...stack.parts.map((part) => `- ${part.role}: ${part.choice}`)].join("\n") }],
  });

  await createStart({
    slug: created.slug,
    kind: input.kind,
    brief: input.brief,
    stack: { id: stack.id, name: stack.name, parts: stack.parts },
    boards: [],
    drawing: { status: "idle" },
    tasksAdded: false,
    createdAt: new Date().toISOString(),
  });

  // The workspace exists now. What follows is reported, never thrown: an error
  // here would read as "nothing was created" and invite a second try.
  const warnings: string[] = [];
  if (repoPath) await createProjectFolder(created.slug).catch((error: Error) => warnings.push(`The code folder was not made. ${error.message}`));
  if (input.referenceAssetIds.length > 0) {
    const attached = await attachReferencesToWorkspace(created.slug, input.referenceAssetIds).catch(() => [] as string[]);
    if (attached.length < new Set(input.referenceAssetIds).size) warnings.push("Some references were not attached. Add them from the Taste Vault.");
  }
  return { slug: created.slug, warnings };
}

/** The code folder a workspace's PROJECT.md names, if any. */
export async function linkedFolder(slug: string): Promise<string | undefined> {
  const project = await readOptionalFile(`projects/${slug}/PROJECT.md`);
  return project ? parseRepositoryPath(project) : undefined;
}

export async function inspectForImport(input: string): Promise<FolderInspection> {
  const folder = await resolveImportFolder(input);
  let workspace: string | undefined;
  for (const slug of await listDirectory("projects")) {
    const linked = await linkedFolder(slug);
    if (linked && (await samePath(expandHome(linked), folder))) {
      workspace = slug;
      break;
    }
  }
  return { ...(await inspectFolder(folder)), workspace };
}

export async function importProject(raw: unknown): Promise<{ slug: string; warnings: string[] }> {
  const input = ImportProjectSchema.parse(raw);
  const found = await inspectForImport(input.path);
  if (found.workspace) throw new StartError(`The ${found.workspace} workspace already uses that folder.`, 409);
  const kind = found.kind ?? "software";
  const created = await createProject({
    name: input.name,
    goal: input.goal || found.description,
    type: typeLabel(kind),
    state: "active",
    priority: "medium",
    repoPath: found.path,
    configuration: { workspaceType: TYPE[kind] },
    decisions: found.tech.length > 0 ? [{ title: "Imported project", body: `Built with ${found.tech.join(", ")}. Read from the folder on import.` }] : undefined,
  });
  return { slug: created.slug, warnings: found.isGit ? [] : ["This folder has no git history. AgentOS sets git up when the first job runs."] };
}
