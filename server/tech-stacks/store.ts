import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { StackLibrarySchema, type FoundStack, type StackInput, type StackLibrary, type TechStack } from "../../shared/tech-stack-types";
import { uiStateDir } from "../agentos/session-store";
import { DEFAULT_STACKS, DEFAULTS_CHECKED_AT } from "./defaults";

/** The stack library, in `~/.agentos-ui/tech-stacks.json`. Starts as the defaults. */

export class StackError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "StackError";
  }
}

const file = () => path.join(uiStateDir(), "tech-stacks.json");

function fresh(): StackLibrary {
  return { stacks: DEFAULT_STACKS.map((stack) => ({ ...stack, links: [], updatedAt: DEFAULTS_CHECKED_AT })), found: [], search: { status: "idle", failedSources: [] } };
}

export async function readLibrary(): Promise<StackLibrary> {
  let raw: string;
  try {
    raw = await fs.readFile(file(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fresh();
    throw error;
  }
  // A damaged file is reported, never replaced: the owner's own stacks are in it.
  try {
    return StackLibrarySchema.parse(JSON.parse(raw));
  } catch {
    throw new StackError(`The tech stack file is damaged: ${file()}. Fix it, or move it away to start again.`, 500);
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Read, change, write: one at a time, and atomic. */
export function changeLibrary(change: (library: StackLibrary) => void): Promise<StackLibrary> {
  const run = queue.then(async () => {
    const library = await readLibrary();
    change(library);
    await fs.mkdir(uiStateDir(), { recursive: true });
    const temporary = `${file()}.${process.pid}.tmp`;
    await fs.writeFile(temporary, `${JSON.stringify(library, null, 2)}\n`, "utf8");
    await fs.rename(temporary, file());
    return library;
  });
  queue = run.catch(() => undefined);
  return run;
}

function find(library: StackLibrary, id: string): TechStack {
  const stack = library.stacks.find((entry) => entry.id === id);
  if (!stack) throw new StackError("That tech stack is not in the library.", 404);
  return stack;
}

export async function getStack(id: string): Promise<TechStack> {
  return find(await readLibrary(), id);
}

const now = () => new Date().toISOString();

function insert(library: StackLibrary, input: StackInput, links: FoundStack["links"]): void {
  library.stacks.push({ ...input, id: randomUUID(), isDefault: !library.stacks.some((stack) => stack.kind === input.kind), links, updatedAt: now() });
}

export const addStack = (input: StackInput) => changeLibrary((library) => insert(library, input, []));

export const editStack = (id: string, input: StackInput) =>
  changeLibrary((library) => {
    const stack = find(library, id);
    if (stack.kind !== input.kind) throw new StackError("A stack keeps its project type. Add a new stack instead.");
    Object.assign(stack, input, { updatedAt: now() });
  });

export const makeDefault = (id: string) =>
  changeLibrary((library) => {
    const { kind } = find(library, id);
    for (const stack of library.stacks) if (stack.kind === kind) stack.isDefault = stack.id === id;
  });

export const removeStack = (id: string) =>
  changeLibrary((library) => {
    if (find(library, id).isDefault) throw new StackError("This is the default. Make another stack the default first.", 409);
    library.stacks = library.stacks.filter((stack) => stack.id !== id);
  });

/** Takes a found stack out of the list, and into the library when `keep` is set. */
export const settleFound = (id: string, keep: boolean) =>
  changeLibrary((library) => {
    const found = library.found.find((entry) => entry.id === id);
    if (!found) throw new StackError("That suggestion is gone.", 404);
    if (keep) insert(library, { kind: found.kind, group: found.group, name: found.name, summary: found.summary, parts: found.parts }, found.links);
    library.found = library.found.filter((entry) => entry.id !== id);
  });
