import { z } from "zod";

/**
 * The tech stacks AgentOS builds with: the library behind Operations → Tech
 * stacks and the stack menu when a workspace is created. A stack belongs to
 * one project kind and sits in a named group.
 */

export const ProjectKindSchema = z.enum(["app", "website", "software"]);
export type ProjectKind = z.infer<typeof ProjectKindSchema>;
export const PROJECT_KINDS = ProjectKindSchema.options;

export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = { app: "App", website: "Website", software: "Software" };
export const PROJECT_KIND_DETAIL: Record<ProjectKind, string> = {
  app: "Runs on a phone or tablet, from the App Store or Google Play.",
  website: "Opens in a browser: a site, a shop, or a web app with logins.",
  software: "Installs on a computer: Mac, Windows or Linux.",
};

const Line = (max: number) => z.string().trim().min(1).max(max);

export const StackPartSchema = z.object({ role: Line(40), choice: Line(120) });
export const StackLinkSchema = z.object({ title: Line(300), url: z.url({ protocol: /^https?$/ }).max(2000) });

/** What a person can write. The id and dates are AgentOS's own. */
export const StackInputSchema = z
  .object({
    kind: ProjectKindSchema,
    group: Line(60),
    name: Line(80),
    summary: Line(400),
    parts: z.array(StackPartSchema).min(1).max(16),
  })
  .strict();
export type StackInput = z.infer<typeof StackInputSchema>;

export const TechStackSchema = StackInputSchema.extend({
  id: z.string(),
  /** Chosen first for its kind when a project is created. One per kind. */
  isDefault: z.boolean(),
  links: z.array(StackLinkSchema).max(6),
  updatedAt: z.string(),
}).strip();
export type TechStack = z.infer<typeof TechStackSchema>;

/** A stack the search proposes. Nothing uses it until a person adds it. */
export const FoundStackSchema = StackInputSchema.extend({
  id: z.string(),
  /** Why it is worth a look now, and what to be careful of. */
  why: Line(400),
  caution: z.string().trim().max(300).optional(),
  links: z.array(StackLinkSchema).min(1).max(6),
  foundAt: z.string(),
}).strip();
export type FoundStack = z.infer<typeof FoundStackSchema>;

export const StackSearchSchema = z.object({
  status: z.enum(["idle", "running", "failed"]),
  finishedAt: z.string().optional(),
  error: z.string().optional(),
  /** Articles and videos read by the last finished search. */
  read: z.number().int().nonnegative().optional(),
  /** Sources that did not answer, by name. */
  failedSources: z.array(z.string()).default([]),
});

export const StackLibrarySchema = z.object({
  stacks: z.array(TechStackSchema),
  found: z.array(FoundStackSchema),
  search: StackSearchSchema,
});
export type StackLibrary = z.infer<typeof StackLibrarySchema>;

export interface StackGroup<T> {
  group: string;
  stacks: T[];
}

/** One kind's stacks by group, the default's group first, then by name. */
export function groupStacks(stacks: readonly TechStack[], kind: ProjectKind): StackGroup<TechStack>[] {
  const groups = new Map<string, TechStack[]>();
  for (const stack of stacks) if (stack.kind === kind) groups.set(stack.group, [...(groups.get(stack.group) ?? []), stack]);
  return [...groups]
    .map(([group, entries]) => ({ group, stacks: entries.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name)) }))
    .sort((a, b) => Number(b.stacks[0].isDefault) - Number(a.stacks[0].isDefault) || a.group.localeCompare(b.group));
}
