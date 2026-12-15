import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { usesWebsiteFlow, type StoryboardDraft } from "../../../shared/project-start-types";
import { resolveWorkspaceTabs } from "../../../shared/workspace";

/** Temporary directories throughout. */
const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "agentos-start-")));
process.env.AGENTOS_UI_DIR = path.join(directory, "state");
process.env.AGENTOS_MEDIA_DIR = path.join(directory, "media");
process.env.AGENTOS_ROOT = path.join(directory, "vault");
process.env.AGENTOS_PROJECTS_ROOT = path.join(directory, "projects");

const { createNewProject, importProject, inspectForImport } = await import("../create");
const { listFolders, resolveImportFolder } = await import("../folders");
const { projectBriefFor, buildChatPrompt } = await import("../brief");
const { changeStart, readStart } = await import("../store");
const { approveBoard, changeStack, currentStart, drawBoards, editBoard, reopenBoards, storyboardPrompt } = await import("../storyboards");
const { createAsset } = await import("../../designs/library");
const { ORIGINALS, resolveMedia } = await import("../../designs/media");

const vaultFile = (slug: string, name: string) => fs.readFile(path.join(directory, "vault", "projects", slug, name), "utf8");
const board = (name: string): StoryboardDraft => ({
  name,
  idea: `${name} idea`,
  screens: [
    { name: "Today", purpose: "See the day.", blocks: [{ kind: "list", label: "Today's jobs" }] },
    { name: "Job", purpose: "Finish a job.", blocks: [{ kind: "button", label: "Mark done" }] },
  ],
});
const reply = (...names: string[]) => JSON.stringify({ boards: names.map(board) });

before(async () => {
  await fs.mkdir(path.join(directory, "vault", "projects"), { recursive: true });
  await fs.mkdir(path.join(directory, "projects"), { recursive: true });
});
after(() => fs.rm(directory, { recursive: true, force: true }));

describe("a new project", () => {
  it("makes the workspace, the folder, the start record and the stack decision", async () => {
    const { slug, warnings } = await createNewProject({ kind: "software", name: "Job Desk", brief: "A desk tool for jobs.\nMore detail.", stackId: "software-electron" });
    assert.deepEqual({ slug, warnings }, { slug: "job-desk", warnings: [] });
    assert.ok((await fs.stat(path.join(directory, "projects", "job-desk"))).isDirectory());
    assert.match(await vaultFile(slug, "PROJECT.md"), /projects\/job-desk/);
    assert.match(await vaultFile(slug, "DECISIONS.md"), /Tech stack: Electron/);
    assert.equal((await readStart(slug))?.stack.name, "Electron");
  });

  it("refuses a stack of another kind, and writes nothing", async () => {
    await assert.rejects(createNewProject({ kind: "app", name: "Wrong", brief: "x", stackId: "software-electron" }), /not a stack for this kind/);
    await assert.rejects(vaultFile("wrong", "PROJECT.md"));
  });

  it("refuses a folder that exists before it makes a workspace", async () => {
    await fs.mkdir(path.join(directory, "projects", "taken"));
    await assert.rejects(createNewProject({ kind: "app", name: "Taken", brief: "x", stackId: "app-expo" }), /already exists/);
    await assert.rejects(vaultFile("taken", "PROJECT.md"));
  });

  it("works without a folder, and says when a reference was not attached", async () => {
    const { slug, warnings } = await createNewProject({ kind: "app", name: "No Folder", brief: "x", stackId: "app-expo", createFolder: false, referenceAssetIds: ["gone"] });
    assert.equal(warnings.length, 1);
    await assert.rejects(fs.stat(path.join(directory, "projects", slug)));
  });
});

describe("an existing project", () => {
  it("reads what the folder is, imports it unchanged, and refuses it twice", async () => {
    const folder = path.join(directory, "projects", "old-app");
    await fs.mkdir(folder);
    await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({ description: "An old app", dependencies: { expo: "58", react: "19" } }));
    const found = await inspectForImport(folder);
    assert.deepEqual({ kind: found.kind, tech: found.tech, isGit: found.isGit, workspace: found.workspace }, { kind: "app", tech: ["Expo", "React"], isGit: false, workspace: undefined });
    const { slug } = await importProject({ path: folder, name: "Old App" });
    assert.match(await vaultFile(slug, "PROJECT.md"), /An old app/);
    assert.deepEqual(await fs.readdir(folder), ["package.json"]);
    assert.equal(await readStart(slug), undefined);
    await assert.rejects(importProject({ path: folder, name: "Again" }), /already uses that folder/);
    assert.ok((await listFolders()).folders.some((entry) => entry.name === "old-app"));
  });

  it("refuses relative paths, system folders, hidden folders, links out, and the vault", async () => {
    const hidden = path.join(directory, "projects", ".secret");
    await fs.mkdir(hidden);
    const link = path.join(directory, "projects", "link");
    await fs.symlink("/usr", link);
    for (const bad of ["old-app", "/", "/usr", "~", hidden, link, path.join(directory, "vault")]) await assert.rejects(resolveImportFolder(bad), bad);
  });
});

describe("storyboards", () => {
  const slug = "boards";
  before(() => createNewProject({ kind: "app", name: "Boards", brief: "Track jobs.", stackId: "app-expo", createFolder: false }));

  it("shows Claude the references, and only them", async () => {
    const asset = await createAsset({ id: "ref", filename: "ref.png", storedName: "ref.png", hasThumbnail: false, type: "reference" });
    const original = resolveMedia(ORIGINALS, "ref.png");
    await fs.mkdir(path.dirname(original), { recursive: true });
    await fs.writeFile(original, "png");
    const { attachReferencesToWorkspace } = await import("../../taste/taste");
    await attachReferencesToWorkspace(slug, [asset.id]);
    let seen: string[] = [];
    let folder = "";
    const { start, done } = await drawBoards(slug, {}, async (prompt, where) => {
      folder = where;
      seen = await fs.readdir(where);
      assert.match(prompt, /reference-1\.png/);
      return reply("One", "Two", "Three");
    });
    assert.equal(start.drawing.status, "running");
    await assert.rejects(drawBoards(slug, {}, async () => reply()), /being drawn/);
    await done;
    assert.deepEqual(seen, ["reference-1.png"]);
    await assert.rejects(fs.stat(folder));
    assert.deepEqual((await currentStart(slug))?.boards.map((entry) => [entry.id, entry.name, entry.version]), [["a", "One", 1], ["b", "Two", 1], ["c", "Three", 1]]);
  });

  it("redraws one board from a note and leaves the others", async () => {
    const { done } = await drawBoards(slug, { boardId: "b", note: "Add a map" }, async (prompt) => {
      assert.match(prompt, /Add a map/);
      return reply("Two again");
    });
    await done;
    assert.deepEqual((await currentStart(slug))?.boards.map((entry) => [entry.name, entry.version]), [["One", 1], ["Two again", 2], ["Three", 1]]);
  });

  it("keeps the boards when a drawing fails, and says why", async () => {
    await (await drawBoards(slug, {}, async () => "sorry")).done;
    const start = await currentStart(slug);
    assert.equal(start?.boards.length, 3);
    assert.match(start?.drawing.error ?? "", /could not be read/);
  });

  it("shows a drawing lost to a restart as failed", async () => {
    await changeStart(slug, (start) => {
      start.drawing = { status: "running" };
    });
    assert.match((await currentStart(slug))?.drawing.error ?? "", /restarted/);
  });

  it("takes the owner's edit, and refuses one made on an older version", async () => {
    await editBoard(slug, "a", 1, { ...board("One"), idea: "Mine" });
    await assert.rejects(editBoard(slug, "a", 1, board("One")), /changed since/);
    assert.equal((await readStart(slug))?.boards[0].idea, "Mine");
  });

  it("turns the approved screens into tasks once, and tells workers and chats", async () => {
    assert.match((await projectBriefFor(slug)) ?? "", /No storyboard is approved/);
    await approveBoard(slug, "a");
    await assert.rejects(drawBoards(slug, {}, async () => ""), /approved/);
    await reopenBoards(slug);
    const start = await approveBoard(slug, "b");
    const tasks = await vaultFile(slug, "TASKS.md");
    assert.equal(tasks.match(/Build the Today screen/g)?.length, 1);
    assert.match(tasks, /Set up the project with Expo \+ Supabase/);
    assert.match(await vaultFile(slug, "DECISIONS.md"), /Storyboard approved: Two again/);
    assert.match((await projectBriefFor(slug)) ?? "", /Approved storyboard: Two again/);
    assert.match(buildChatPrompt(start, { name: "Boards" }), /no code folder/);
    assert.equal(await projectBriefFor("no-such"), undefined);
  });

  it("changes the stack only within the kind", async () => {
    assert.equal((await changeStack(slug, "app-swiftui")).stack.name, "SwiftUI");
    await assert.rejects(changeStack(slug, "website-next"), /not a stack for this kind/);
  });

  it("asks for three different boards, or for one", async () => {
    const start = (await readStart(slug))!;
    assert.match(storyboardPrompt(start, [], {}), /Draw three storyboards/);
    assert.match(storyboardPrompt(start, [], { boardId: "a" }), /Draw this one/);
  });
});

describe("where a project goes next", () => {
  it("sends only Next.js websites to the website flow", () => {
    const stack = (choice: string) => ({ id: "x", name: "x", parts: [{ role: "Framework", choice }] });
    assert.equal(usesWebsiteFlow({ kind: "website", stack: stack("Next.js 16") }), true);
    assert.equal(usesWebsiteFlow({ kind: "website", stack: stack("Astro 7") }), false);
    assert.equal(usesWebsiteFlow({ kind: "software", stack: stack("Next.js 16") }), false);
  });

  it("shows the Start tab first, and only where there is a start", () => {
    assert.equal(resolveWorkspaceTabs({ type: "product", hasStart: true }).primary[0], "start");
    const without = resolveWorkspaceTabs({ type: "product" });
    assert.ok(![...without.primary, ...without.more].includes("start"));
  });
});
