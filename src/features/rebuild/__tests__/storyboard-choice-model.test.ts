import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RebuildArtifact } from "@shared/website-rebuild-types";
import { boardLabel, canChoose, groupBoards, storyboardImages } from "../storyboard-choice-model";

const image = (title: string, revision = 1, stage: RebuildArtifact["stage"] = "storyboard"): RebuildArtifact => ({ id: `${title}-${revision}`, stage, media: "image", title, path: title, href: `/x/${title}`, revision, createdAt: "2026-01-01T00:00:00Z" });

describe("groupBoards", () => {
  it("pairs each board's desktop and phone sketch, in A, B, C order", () => {
    const boards = groupBoards([image("board-c (mobile)"), image("board-a (desktop)"), image("board-a (mobile)"), image("board-b (desktop)")]);
    assert.deepEqual(boards.map((board) => board.id), ["board-a", "board-b", "board-c"]);
    assert.ok(boards[0].desktop && boards[0].mobile);
    assert.ok(boards[1].desktop && !boards[1].mobile);
    assert.ok(!boards[2].desktop && boards[2].mobile);
  });
  it("ignores titles that are not a storyboard", () => {
    const boards = groupBoards([image("concept-a (desktop)"), image("board-z (desktop)"), image("board-a")]);
    assert.ok(boards.every((board) => !canChoose(board)));
  });
  it("still returns all three when there are no images", () => {
    assert.equal(groupBoards([]).length, 3);
  });
});

describe("storyboardImages", () => {
  const all = [image("board-a (desktop)", 1), image("board-a (desktop)", 2), image("hero", 2, "hero")];
  it("shows the latest revision while one is under review", () => {
    assert.deepEqual(storyboardImages(all, { approvedRevision: undefined }).map((entry) => entry.revision), [2]);
  });
  it("shows the approved revision once there is one", () => {
    assert.deepEqual(storyboardImages(all, { approvedRevision: 1 }).map((entry) => entry.revision), [1]);
  });
  it("leaves out other stages' images", () => {
    assert.ok(storyboardImages(all, undefined).every((entry) => entry.stage === "storyboard"));
  });
});

describe("boardLabel", () => {
  it("names a board by its letter", () => assert.equal(boardLabel("board-b"), "Storyboard B"));
});
