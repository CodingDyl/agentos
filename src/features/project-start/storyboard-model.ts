import type { BlockKind, Storyboard, StoryboardDraft, StoryboardScreen } from "@shared/project-start-types";

/** Changes to a storyboard being edited. Pure, so a slip cannot lose a screen. */

export const BLOCK_LABEL: Record<BlockKind, string> = {
  nav: "Menu",
  heading: "Heading",
  text: "Text",
  image: "Picture",
  list: "List",
  cards: "Cards",
  form: "Form",
  button: "Button",
  table: "Table",
  chart: "Chart",
  canvas: "Work area",
};

export const MAX_SCREENS = 10;
export const MIN_SCREENS = 2;
export const MAX_BLOCKS = 10;

export const draftOf = ({ name, idea, fromReferences, screens }: Storyboard): StoryboardDraft => ({ name, idea, fromReferences, screens });

export function changeScreen(draft: StoryboardDraft, at: number, patch: Partial<StoryboardScreen>): StoryboardDraft {
  return { ...draft, screens: draft.screens.map((screen, index) => (index === at ? { ...screen, ...patch } : screen)) };
}

/** Swaps a screen with its neighbour; past either end nothing changes. */
export function moveScreen(draft: StoryboardDraft, at: number, by: -1 | 1): StoryboardDraft {
  const to = at + by;
  if (to < 0 || to >= draft.screens.length) return draft;
  const screens = [...draft.screens];
  [screens[at], screens[to]] = [screens[to], screens[at]];
  return { ...draft, screens };
}

export function removeScreen(draft: StoryboardDraft, at: number): StoryboardDraft {
  return draft.screens.length <= MIN_SCREENS ? draft : { ...draft, screens: draft.screens.filter((_, index) => index !== at) };
}

export function addScreen(draft: StoryboardDraft): StoryboardDraft {
  if (draft.screens.length >= MAX_SCREENS) return draft;
  return { ...draft, screens: [...draft.screens, { name: "", purpose: "", blocks: [{ kind: "heading", label: "" }] }] };
}

/** What still stops this from being saved, in words. */
export function draftProblem(draft: StoryboardDraft): string | undefined {
  if (!draft.name.trim() || !draft.idea.trim()) return "Give the storyboard a name and an idea.";
  for (const [index, screen] of draft.screens.entries()) {
    if (!screen.name.trim() || !screen.purpose.trim()) return `Screen ${index + 1} needs a name and what happens there.`;
    if (screen.blocks.some((block) => !block.label.trim())) return `Screen ${index + 1} has a part with no words.`;
  }
  return undefined;
}
