import fs from "node:fs/promises";
import path from "node:path";
import { ProjectStartSchema, type ProjectStart } from "../../shared/project-start-types";
import { assertSlug } from "../agentos/mutations/tasks";
import { uiStateDir } from "../agentos/session-store";

/** One project's start record, in `~/.agentos-ui/project-starts/<slug>.json`. */

export class StartError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "StartError";
  }
}

const file = (slug: string) => path.join(uiStateDir(), "project-starts", `${assertSlug(slug)}.json`);

export async function readStart(slug: string): Promise<ProjectStart | undefined> {
  let raw: string;
  try {
    raw = await fs.readFile(file(slug), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    return ProjectStartSchema.parse(JSON.parse(raw));
  } catch {
    throw new StartError(`The start record for ${slug} is damaged: ${file(slug)}.`, 500);
  }
}

async function write(start: ProjectStart): Promise<ProjectStart> {
  const target = file(start.slug);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(ProjectStartSchema.parse(start), null, 2)}\n`, "utf8");
  await fs.rename(temporary, target);
  return start;
}

let queue: Promise<unknown> = Promise.resolve();

function serial<T>(work: () => Promise<T>): Promise<T> {
  const run = queue.then(work);
  queue = run.catch(() => undefined);
  return run;
}

export const createStart = (start: ProjectStart) => serial(() => write(start));

/** Read, change, write, one at a time. A change that throws writes nothing. */
export const changeStart = (slug: string, change: (start: ProjectStart) => void) =>
  serial(async () => {
    const start = await readStart(slug);
    if (!start) throw new StartError("This workspace has no start record.", 404);
    change(start);
    return write(start);
  });
