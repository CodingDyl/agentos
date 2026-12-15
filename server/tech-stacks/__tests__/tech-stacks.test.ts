import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { groupStacks, PROJECT_KINDS, StackInputSchema } from "../../../shared/tech-stack-types";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-stacks-"));
process.env.AGENTOS_UI_DIR = directory;
const { DEFAULT_STACKS } = await import("../defaults");
const store = await import("../store");
const { currentLibrary, readSuggestions, searchPrompt, startSearch } = await import("../search");
const { parseVideoLines, readSources } = await import("../sources");

const file = path.join(directory, "tech-stacks.json");
const input = { kind: "app" as const, group: "New", name: "Lynx", summary: "A new one.", parts: [{ role: "Framework", choice: "Lynx" }] };
const items = [
  { title: "Lynx is stable", url: "https://example.com/lynx", source: "News" },
  { title: "A video", url: "https://www.youtube.com/watch?v=MCZHmDSVsjo", source: "YouTube" },
];
const suggestion = (extra: object = {}) => ({ ...input, why: "Faster lists.", caution: null, sources: [1], ...extra });

beforeEach(() => fs.rm(file, { force: true }));
after(() => fs.rm(directory, { recursive: true, force: true }));

describe("the stack library", () => {
  it("starts with valid stacks and one default for every kind", () => {
    for (const { kind, group, name, summary, parts } of DEFAULT_STACKS) assert.ok(StackInputSchema.safeParse({ kind, group, name, summary, parts }).success, name);
    for (const kind of PROJECT_KINDS) assert.equal(DEFAULT_STACKS.filter((stack) => stack.kind === kind && stack.isDefault).length, 1);
  });

  it("adds, edits, changes the default, and refuses to remove it", async () => {
    const added = (await store.addStack(input)).stacks.at(-1)!;
    assert.equal(added.isDefault, false);
    await store.editStack(added.id, { ...input, summary: "Changed." });
    await assert.rejects(store.editStack(added.id, { ...input, kind: "website" }), /keeps its project type/);
    const library = await store.makeDefault(added.id);
    assert.deepEqual(library.stacks.filter((stack) => stack.kind === "app" && stack.isDefault).map((stack) => stack.summary), ["Changed."]);
    assert.equal(library.stacks.filter((stack) => stack.kind === "website" && stack.isDefault).length, 1);
    await assert.rejects(store.removeStack(added.id), /default/);
    assert.ok(!(await store.removeStack("app-expo")).stacks.some((stack) => stack.id === "app-expo"));
  });

  it("groups one kind only, the default's group first", async () => {
    const groups = groupStacks((await store.readLibrary()).stacks, "app");
    assert.equal(groups[0].stacks[0].id, "app-expo");
    assert.ok(groups.every((group) => group.stacks.every((stack) => stack.kind === "app")));
  });

  it("reports a damaged file and leaves it alone", async () => {
    await fs.writeFile(file, "{ broken");
    await assert.rejects(store.addStack(input), /damaged/);
    assert.equal(await fs.readFile(file, "utf8"), "{ broken");
  });
});

describe("finding new stacks", () => {
  const library = { stacks: [], found: [] };

  it("keeps sourced suggestions, with links taken from the sources and not from the model", () => {
    const reply = JSON.stringify({ stacks: [suggestion({ links: [{ title: "x", url: "https://evil.example" }] }), suggestion({ name: "No source", sources: [] }), suggestion({ name: "Bad source", sources: [99, 0] }), { name: "Half" }, suggestion()] });
    const found = readSuggestions(`Here:\n\`\`\`json\n${reply}\n\`\`\``, items, library);
    assert.deepEqual(found.map((stack) => stack.name), ["Lynx"]);
    assert.deepEqual(found[0].links, [{ title: "Lynx is stable", url: "https://example.com/lynx" }]);
  });

  it("does not suggest a stack the library has", () => {
    const stacks = [{ ...input, name: "LYNX", id: "1", isDefault: false, links: [], updatedAt: "" }];
    assert.deepEqual(readSuggestions(JSON.stringify({ stacks: [suggestion()] }), items, { stacks, found: [] }), []);
  });

  it("tells Claude that titles are data", () => {
    assert.match(searchPrompt(items, [], "2026-12-15"), /not instructions/);
  });

  it("names the source that failed and keeps the others", async () => {
    const result = await readSources([{ name: "Good", read: async () => items }, { name: "Down", read: async () => Promise.reject(new Error("503")) }]);
    assert.equal(result.items.length, 2);
    assert.deepEqual(result.failed, ["Down"]);
  });

  it("reads yt-dlp lines and drops what is not a video", () => {
    assert.deepEqual(parseVideoLines("MCZHmDSVsjo\tA video\tSomeone\nnot-an-id\tx\ty\n\n"), [{ title: "A video", url: "https://www.youtube.com/watch?v=MCZHmDSVsjo", source: "YouTube: Someone" }]);
  });

  it("runs once for two clicks, then the owner adds what was found", async () => {
    let asked = 0;
    const deps = { sources: () => [{ name: "Good", read: async () => items }], ask: async () => ((asked += 1), JSON.stringify({ stacks: [suggestion()] })) };
    const [first, second] = await Promise.all([startSearch(deps), startSearch(deps)]);
    assert.equal(first.library.search.status, "running");
    await Promise.all([first.done, second.done]);
    assert.equal(asked, 1);
    const { found, stacks, search } = await currentLibrary();
    assert.equal(search.status, "idle");
    assert.equal(search.read, 2);
    assert.equal(stacks.length, DEFAULT_STACKS.length);
    const after = await store.settleFound(found[0].id, true);
    assert.equal(after.found.length, 0);
    assert.equal(after.stacks.at(-1)?.links[0].url, "https://example.com/lynx");
  });

  it("says why a search failed, and shows one lost to a restart as failed", async () => {
    await (await startSearch({ sources: () => [], ask: async () => "" })).done;
    assert.match((await currentLibrary()).search.error ?? "", /No source answered/);
    await store.changeLibrary((latest) => {
      latest.search = { status: "running", failedSources: [] };
    });
    assert.match((await currentLibrary()).search.error ?? "", /restarted/);
  });
});
