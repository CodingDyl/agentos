import { z } from "zod";
import { ProjectKindSchema, StackPartSchema } from "./tech-stack-types";

/**
 * How every new project starts: a kind, a stack, the owner's references, then
 * storyboards drawn and redrawn together until one is approved. The record
 * stays with the workspace, and every worker job and chat there is told it.
 */

const Text = (max: number) => z.string().trim().min(1).max(max);

/** The simple shapes a storyboard screen is made of. Low fidelity on purpose. */
export const BlockKindSchema = z.enum(["nav", "heading", "text", "image", "list", "cards", "form", "button", "table", "chart", "canvas"]);
export type BlockKind = z.infer<typeof BlockKindSchema>;

export const StoryboardBlockSchema = z.object({ kind: BlockKindSchema, label: Text(160) });
export type StoryboardBlock = z.infer<typeof StoryboardBlockSchema>;
export const StoryboardScreenSchema = z.object({
  name: Text(60),
  /** What the person does here, and what comes next. */
  purpose: Text(300),
  blocks: z.array(StoryboardBlockSchema).min(1).max(10),
});
export type StoryboardScreen = z.infer<typeof StoryboardScreenSchema>;

export const StoryboardDraftSchema = z.object({
  name: Text(80),
  /** What makes this direction different from the others. */
  idea: Text(500),
  /** What was taken from the references. */
  fromReferences: z.string().trim().max(400).optional(),
  screens: z.array(StoryboardScreenSchema).min(2).max(10),
});
export type StoryboardDraft = z.infer<typeof StoryboardDraftSchema>;

export const BOARD_IDS = ["a", "b", "c"] as const;
export const BoardIdSchema = z.enum(BOARD_IDS);
export type BoardId = z.infer<typeof BoardIdSchema>;

export const StoryboardSchema = StoryboardDraftSchema.extend({ id: BoardIdSchema, version: z.number().int().positive() });
export type Storyboard = z.infer<typeof StoryboardSchema>;

export const StartStackSchema = z.object({ id: z.string(), name: z.string(), parts: z.array(StackPartSchema) });

export const ProjectStartSchema = z.object({
  slug: z.string(),
  kind: ProjectKindSchema,
  brief: z.string(),
  stack: StartStackSchema,
  boards: z.array(StoryboardSchema),
  drawing: z.object({ status: z.enum(["idle", "running", "failed"]), boardId: BoardIdSchema.optional(), error: z.string().optional() }),
  approved: z.object({ boardId: BoardIdSchema, at: z.string() }).optional(),
  /** Set once the approved screens became tasks, so approving again never adds them twice. */
  tasksAdded: z.boolean().default(false),
  createdAt: z.string(),
});
export type ProjectStart = z.infer<typeof ProjectStartSchema>;

/** What the Start tab reads: the record, plus the message that opens a build chat. */
export const ProjectStartViewSchema = z.object({ start: ProjectStartSchema.nullable(), chatPrompt: z.string().optional() });
export type ProjectStartView = z.infer<typeof ProjectStartViewSchema>;

export const NewProjectSchema = z
  .object({
    kind: ProjectKindSchema,
    name: Text(120),
    slug: z.string().trim().max(64).optional(),
    brief: Text(8000),
    stackId: Text(120),
    referenceAssetIds: z.array(Text(200)).max(12).default([]),
    /** Make a folder for the code under the projects folder. */
    createFolder: z.boolean().default(true),
  })
  .strict();
export type NewProjectInput = z.input<typeof NewProjectSchema>;

export const ImportProjectSchema = z.object({ path: Text(1000), name: Text(120), goal: z.string().trim().max(2000).optional() }).strict();
export const FolderPathSchema = z.object({ path: Text(1000) }).strict();
export const DrawBoardsSchema = z.object({ boardId: BoardIdSchema.optional(), note: z.string().trim().max(4000).optional() }).strict();
export const EditBoardSchema = z.object({ version: z.number().int().positive(), board: StoryboardDraftSchema }).strict();
export const ApproveBoardSchema = z.object({ boardId: BoardIdSchema }).strict();
export const ChangeStackSchema = z.object({ stackId: Text(120) }).strict();

/** A folder on this machine that could become a workspace. */
export const FolderInspectionSchema = z.object({
  path: z.string(),
  name: z.string(),
  description: z.string().optional(),
  isGit: z.boolean(),
  kind: ProjectKindSchema.optional(),
  /** What the folder is built with, read from its own manifest. */
  tech: z.array(z.string()),
  /** The workspace that already uses this folder. */
  workspace: z.string().optional(),
});
export type FolderInspection = z.infer<typeof FolderInspectionSchema>;

export const FolderListSchema = z.object({
  root: z.string().optional(),
  folders: z.array(z.object({ name: z.string(), path: z.string() })),
  /** Why there is no list, in words that say what to do. */
  problem: z.string().optional(),
});
export type FolderList = z.infer<typeof FolderListSchema>;

/** The website build flow makes Next.js sites only. Any other website is storyboarded here. */
export function usesWebsiteFlow(start: Pick<ProjectStart, "kind" | "stack">): boolean {
  return start.kind === "website" && start.stack.parts.some((part) => /next\.?js/i.test(part.choice));
}
