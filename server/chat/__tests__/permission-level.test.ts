import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-permission-level-"));
process.env.AGENTOS_UI_DIR = directory;

const { permissionLevel, setPermissionLevel } = await import("../permission-level");

after(() => fs.rmSync(directory, { recursive: true, force: true }));

describe("the chat permission level", () => {
  beforeEach(() => fs.rmSync(path.join(directory, "chat-permissions.json"), { force: true }));

  it("is cautious until the operator chooses", () => {
    assert.equal(permissionLevel(), "cautious");
  });

  it("remembers the level the operator set", () => {
    setPermissionLevel("full");
    assert.equal(permissionLevel(), "full");
    setPermissionLevel("ask");
    assert.equal(permissionLevel(), "ask");
  });

  it("falls back to cautious when the file is damaged or holds something else", () => {
    fs.writeFileSync(path.join(directory, "chat-permissions.json"), "{not json");
    assert.equal(permissionLevel(), "cautious");
    fs.writeFileSync(path.join(directory, "chat-permissions.json"), JSON.stringify({ level: "everything" }));
    assert.equal(permissionLevel(), "cautious");
  });
});
