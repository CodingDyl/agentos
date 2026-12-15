import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { StoryboardDraftSchema, type StoryboardDraft } from "../../../../shared/project-start-types";
import { addScreen, changeScreen, draftProblem, MAX_SCREENS, moveScreen, removeScreen } from "../storyboard-model";

const screen = (name: string) => ({ name, purpose: `Do ${name}`, blocks: [{ kind: "heading" as const, label: name }] });
const draft: StoryboardDraft = { name: "One", idea: "Start from today", screens: [screen("Today"), screen("Booking"), screen("Done")] };
const names = (value: StoryboardDraft) => value.screens.map((entry) => entry.name);

describe("editing a storyboard", () => {
  it("moves a screen, and stops at both ends", () => {
    assert.deepEqual(names(moveScreen(draft, 0, 1)), ["Booking", "Today", "Done"]);
    assert.equal(moveScreen(draft, 0, -1), draft);
    assert.equal(moveScreen(draft, 2, 1), draft);
  });

  it("changes one screen and leaves the original alone", () => {
    assert.deepEqual(names(changeScreen(draft, 1, { name: "Pay" })), ["Today", "Pay", "Done"]);
    assert.equal(draft.screens[1].name, "Booking");
  });

  it("never goes under two screens or over the most the server takes", () => {
    const two = removeScreen(draft, 0);
    assert.equal(removeScreen(two, 0), two);
    let many = draft;
    for (let count = 0; count < 20; count += 1) many = addScreen(many);
    assert.equal(many.screens.length, MAX_SCREENS);
  });

  it("names what is missing, and what it lets through the server accepts", () => {
    assert.match(draftProblem(addScreen(draft)) ?? "", /Screen 4/);
    assert.match(draftProblem(changeScreen(draft, 0, { blocks: [{ kind: "text", label: " " }] })) ?? "", /Screen 1/);
    assert.equal(draftProblem(draft), undefined);
    assert.ok(StoryboardDraftSchema.safeParse(draft).success);
  });
});
