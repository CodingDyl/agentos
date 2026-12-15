import { STORYBOARD_IDS, STORYBOARD_NAME, type RebuildArtifact, type RebuildStage, type StoryboardId } from "@shared/website-rebuild-types";

/** One storyboard option: its sketch at desktop and phone width. A width the worker did not produce is missing. */
export interface Board {
  id: StoryboardId;
  desktop?: RebuildArtifact;
  mobile?: RebuildArtifact;
}

const TITLE = /^(board-[a-z]) \((desktop|mobile)\)$/;

/** "Storyboard A". */
export const boardLabel = (id: string) => `Storyboard ${id.replace("board-", "").toUpperCase()}`;

/** "Storyboard A: Shortest path", for headings where the journey is worth reading. */
export const boardTitle = (id: string) => `${boardLabel(id)}${STORYBOARD_NAME[id as StoryboardId] ? `: ${STORYBOARD_NAME[id as StoryboardId]}` : ""}`;

/**
 * Groups the stage's image artifacts by the board in their title
 * (`board-a (desktop)`), always in A, B, C order. A board with no image still
 * comes back, so the page can say which one is missing rather than skip it.
 */
export function groupBoards(images: readonly RebuildArtifact[]): Board[] {
  const boards = new Map<string, Board>(STORYBOARD_IDS.map((id) => [id, { id }]));
  for (const image of images) {
    const match = TITLE.exec(image.title);
    const board = match ? boards.get(match[1]) : undefined;
    if (!match || !board) continue;
    board[match[2] as "desktop" | "mobile"] = image;
  }
  return [...boards.values()];
}

/** The storyboard stage's images for the revision to show: the approved one once there is one, else the latest. */
export function storyboardImages(artifacts: readonly RebuildArtifact[], stage: Pick<RebuildStage, "approvedRevision"> | undefined): RebuildArtifact[] {
  const images = artifacts.filter((artifact) => artifact.stage === "storyboard" && artifact.media === "image");
  const revision = stage?.approvedRevision ?? images.reduce((max, image) => Math.max(max, image.revision), 0);
  return images.filter((image) => image.revision === revision);
}

/** Only a board that has a sketch to look at can be chosen. */
export const canChoose = (board: Board | undefined): boolean => Boolean(board && (board.desktop || board.mobile));
