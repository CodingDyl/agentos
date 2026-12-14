import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agentos-agents-"));
const previous = process.env.AGENTOS_UI_DIR;
process.env.AGENTOS_UI_DIR = directory;

const {
  getAgentRecord,
  listAgentRecords,
  resetAgentsCache,
  updateAgentRecord,
  proposeAgentLesson,
  updateAgentLesson,
  deleteAgentLesson,
  AgentStoreError,
} = await import("../store");
const { SEED_AGENTS } = await import("../seeds");

before(() => {
  resetAgentsCache();
});

after(() => {
  resetAgentsCache();
  if (previous === undefined) delete process.env.AGENTOS_UI_DIR;
  else process.env.AGENTOS_UI_DIR = previous;
  fs.rmSync(directory, { recursive: true, force: true });
});

describe("the agent registry", () => {
  it("seeds the operator's team into an empty store", () => {
    const agents = listAgentRecords();
    const ids = agents.map((agent) => agent.id);
    for (const seed of SEED_AGENTS) {
      assert.equal(ids.includes(seed.id), true, `missing seed ${seed.id}`);
    }
    assert.equal(getAgentRecord("chief-of-staff")?.name, "Chief of Staff");
    assert.equal(getAgentRecord("motion-studio")?.avatar, "🎬");
    assert.ok((getAgentRecord("frontend-friend")?.allowedTools.length ?? 0) > 0);
    assert.equal(fs.existsSync(path.join(directory, "agents.json")), true);
  });

  it("fills empty seed allowedTools on an existing registry row", () => {
    const file = path.join(directory, "agents.json");
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as {
      agents: Array<{ id: string; allowedTools: string[] }>;
    };
    parsed.agents = parsed.agents.map((agent) =>
      agent.id === "frontend-friend" ? { ...agent, allowedTools: [] } : agent,
    );
    fs.writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`);
    resetAgentsCache();
    assert.ok((getAgentRecord("frontend-friend")?.allowedTools.length ?? 0) > 0);
  });

  it("persists an edit and does not overwrite it on reload", () => {
    const updated = updateAgentRecord("frontend-friend", {
      standingInstructions: "Prefer existing paper components.",
      creditCeilingUsd: 120,
      memoryNotes: "Expo work lives on pantry-pilot.",
    });
    assert.equal(updated.standingInstructions, "Prefer existing paper components.");
    assert.equal(updated.creditCeilingUsd, 120);

    resetAgentsCache();
    const reread = getAgentRecord("frontend-friend");
    assert.equal(reread?.standingInstructions, "Prefer existing paper components.");
    assert.equal(reread?.creditCeilingUsd, 120);
    assert.equal(reread?.memoryNotes, "Expo work lives on pantry-pilot.");
    assert.equal(reread?.name, "Frontend Friend");
  });

  it("refuses an unknown id", () => {
    assert.throws(() => updateAgentRecord("not-an-agent", { name: "Ghost" }), AgentStoreError);
  });

  it("keeps a seed id that was already known from coming back as a duplicate", () => {
    const before = listAgentRecords().filter((agent) => agent.id === "finance").length;
    resetAgentsCache();
    const after = listAgentRecords().filter((agent) => agent.id === "finance").length;
    assert.equal(before, 1);
    assert.equal(after, 1);
  });
});

describe("specialist lessons", () => {
  const AGENT = "chief-of-staff";
  const clear = () => {
    for (const lesson of getAgentRecord(AGENT)?.lessons ?? []) deleteAgentLesson(AGENT, lesson.id);
  };

  it("loads a registry file written before lessons existed with lessons: []", () => {
    const file = path.join(directory, "agents.json");
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { agents: Array<Record<string, unknown>> };
    const count = parsed.agents.length;
    parsed.agents = parsed.agents.map((agent) => {
      const rest = { ...agent };
      delete rest.lessons;
      return rest;
    });
    fs.writeFileSync(file, `${JSON.stringify(parsed, null, 2)}\n`);
    resetAgentsCache();
    const agents = listAgentRecords();
    assert.equal(agents.length, count);
    assert.ok(agents.every((agent) => Array.isArray(agent.lessons) && agent.lessons.length === 0));
  });

  it("stores one lesson when the same job and text are proposed twice", () => {
    clear();
    const input = { text: "Always run the tests before saying done.", sourceJobId: "job_1", sourceType: "job-rejected" as const };
    const first = proposeAgentLesson(AGENT, input);
    const second = proposeAgentLesson(AGENT, input);
    assert.ok(first);
    assert.match(first.id, /^al-[0-9a-f]{12}$/);
    assert.equal(first.status, "proposed");
    assert.equal(second?.id, first.id);
    assert.equal(getAgentRecord(AGENT)?.lessons.length, 1);
  });

  it("refuses short text and unknown agents", () => {
    assert.equal(proposeAgentLesson(AGENT, { text: "  too short ", sourceType: "manual" }), undefined);
    assert.equal(proposeAgentLesson("not-an-agent", { text: "A perfectly long lesson text.", sourceType: "manual" }), undefined);
  });

  it("activates a lesson and sets approvedAt", () => {
    clear();
    const lesson = proposeAgentLesson(AGENT, { text: "Keep replies short because the owner skims.", sourceType: "manual" });
    assert.ok(lesson);
    const updated = updateAgentLesson(AGENT, lesson.id, { status: "active" });
    assert.equal(updated.status, "active");
    assert.ok(updated.approvedAt);
    assert.equal(getAgentRecord(AGENT)?.lessons[0].status, "active");
    assert.throws(() => updateAgentLesson(AGENT, lesson.id, { text: "short" }), (e: unknown) => e instanceof AgentStoreError && e.status === 400);
    assert.throws(() => updateAgentLesson(AGENT, "nope", {}), (e: unknown) => e instanceof AgentStoreError && e.status === 404);
    assert.throws(() => updateAgentLesson("not-an-agent", lesson.id, {}), (e: unknown) => e instanceof AgentStoreError && e.status === 404);
  });

  it("deletes a lesson", () => {
    clear();
    const lesson = proposeAgentLesson(AGENT, { text: "Never touch the vault from a worker.", sourceType: "manual" });
    assert.ok(lesson);
    deleteAgentLesson(AGENT, lesson.id);
    assert.equal(getAgentRecord(AGENT)?.lessons.length, 0);
    assert.throws(() => deleteAgentLesson(AGENT, lesson.id), (e: unknown) => e instanceof AgentStoreError && e.status === 404);
  });

  it("ignores a lessons key in updateAgentRecord", () => {
    clear();
    proposeAgentLesson(AGENT, { text: "Name the test that proves the change.", sourceType: "manual" });
    updateAgentRecord(AGENT, { lessons: [], mission: "Same mission, edited." });
    const agent = getAgentRecord(AGENT);
    assert.equal(agent?.lessons.length, 1);
    assert.equal(agent?.mission, "Same mission, edited.");
  });

  it("keeps at most 20 proposed lessons, dropping the oldest", () => {
    clear();
    for (let i = 0; i < 22; i += 1) {
      proposeAgentLesson(AGENT, { text: `Lesson number ${i} with enough words.`, sourceType: "manual" });
    }
    const lessons = getAgentRecord(AGENT)?.lessons ?? [];
    assert.equal(lessons.length, 20);
    assert.equal(lessons.some((lesson) => lesson.text.includes("number 0 ")), false);
    assert.equal(lessons.some((lesson) => lesson.text.includes("number 21 ")), true);
  });

  it("refuses with 409 at 60 lessons when none are proposed", () => {
    clear();
    for (let i = 0; i < 60; i += 1) {
      const lesson = proposeAgentLesson(AGENT, { text: `Active lesson ${i} with enough words.`, sourceType: "manual" });
      assert.ok(lesson);
      updateAgentLesson(AGENT, lesson.id, { status: "active" });
    }
    assert.throws(
      () => proposeAgentLesson(AGENT, { text: "One lesson too many for this agent.", sourceType: "manual" }),
      (e: unknown) => e instanceof AgentStoreError && e.status === 409,
    );
    clear();
  });
});
