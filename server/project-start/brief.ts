import { PROJECT_KIND_LABEL } from "../../shared/tech-stack-types";
import type { ProjectStart, Storyboard } from "../../shared/project-start-types";
import { readStart } from "./store";

/** What a worker or a chat is told about how this project started. */

export function storyboardText(board: Storyboard): string {
  return [
    `Approved storyboard: ${board.name}. ${board.idea}`,
    ...board.screens.map((screen, index) => `${index + 1}. ${screen.name}: ${screen.purpose}\n   On screen: ${screen.blocks.map((block) => `${block.kind} (${block.label})`).join("; ")}`),
  ].join("\n");
}

export function startBrief(start: ProjectStart): string {
  const board = start.boards.find((entry) => entry.id === start.approved?.boardId);
  return [
    `Kind: ${PROJECT_KIND_LABEL[start.kind]}`,
    `What the owner wants: ${start.brief}`,
    `Tech stack: ${start.stack.name}`,
    ...start.stack.parts.map((part) => `- ${part.role}: ${part.choice}`),
    "Build with this stack. For each tool, install the current stable release and read its current documentation first: your own knowledge may be old. Do not swap a tool without saying why. If the objective names a different tool, the objective wins.",
    board ? storyboardText(board) : "No storyboard is approved yet, so do not decide screens or flows on your own.",
  ].join("\n");
}

export async function projectBriefFor(slug: string): Promise<string | undefined> {
  const start = await readStart(slug);
  return start ? startBrief(start) : undefined;
}

/** The first message of a build chat. The owner sends it by pressing the button. */
export function buildChatPrompt(start: ProjectStart, where: { name: string; folder?: string; references?: readonly string[] }): string {
  const api = `/api/projects/${start.slug}/start`;
  const references = where.references ?? [];
  return [
    `Let's build ${where.name} together, in this chat.`,
    "",
    `Workspace: ${start.slug}`,
    where.folder ? `Code folder: ${where.folder}. Work only in this folder.` : "There is no code folder yet. Ask me where the code should live before you write any.",
    "",
    startBrief(start),
    "",
    references.length > 0 ? `My references are these pictures. Read them before any design work:\n${references.map((file) => `- ${file}`).join("\n")}` : "I have not added references yet.",
    start.approved ? "Start with a short plan. Then build the first screen, show it to me, and go on from what I say." : `First help me settle the storyboards. Do not write code until I approve one; I do that on the Start tab. Read them with GET ${api}. When I agree to a change, save it with PUT ${api}/boards/<id> and {"version", "board": {"name", "idea", "fromReferences", "screens"}}, so I see it there.`,
  ].join("\n");
}
