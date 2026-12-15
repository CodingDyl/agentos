import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentLessonDeleteResponseSchema, AgentLessonResponseSchema, type AgentLesson, type AgentSummary } from "@shared/agent-types";
import { csv, filterAgents, firstTimePercent, jobsLabel, parseCsv, sortLessonsNewestFirst, splitLessons, trustLabel } from "../agents-model";

describe("firstTimePercent", () => {
  it("is null with nothing decided and a rounded share otherwise", () => {
    assert.equal(firstTimePercent({ decided: 0, approvedFirstTime: 0, sentBack: 0, rejected: 0, window: 20 }), null);
    assert.equal(firstTimePercent({ decided: 3, approvedFirstTime: 2, sentBack: 1, rejected: 0, window: 20 }), 67);
  });
});

describe("trustLabel", () => {
  it("says so when nothing has been decided", () => {
    assert.equal(trustLabel({ decided: 0, approvedFirstTime: 0, sentBack: 0, rejected: 0, window: 20 }), "No decided jobs yet.");
  });

  it("builds the sentence", () => {
    assert.equal(
      trustLabel({ decided: 20, approvedFirstTime: 18, sentBack: 2, rejected: 0, window: 20 }),
      "Approved first time: 18 of the last 20 decided jobs · 2 sent back · 0 rejected",
    );
  });

  it("handles a single decided job", () => {
    assert.equal(
      trustLabel({ decided: 1, approvedFirstTime: 1, sentBack: 0, rejected: 0, window: 20 }),
      "Approved first time: 1 of 1 decided job · 0 sent back · 0 rejected",
    );
  });
});

function agent(partial: Partial<AgentSummary> & Pick<AgentSummary, "id" | "name">): AgentSummary {
  return {
    avatar: "•",
    role: "Role",
    mission: "Mission",
    standingInstructions: "",
    modelRoutes: {},
    allowedModelOverrides: [],
    allowedTools: [],
    allowedConnectors: [],
    allowedSkills: [],
    creditCeilingUsd: 40,
    linkedWorkspaces: [],
    schedules: [],
    memoryNotes: "",
    lessons: [],
    keywords: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    openJobs: 0,
    spend: { usd: 0, ceilingUsd: 40, windowLabel: "January", from: "", to: "", jobs: 0 },
    ...partial,
  };
}

describe("jobsLabel", () => {
  it("counts the month's jobs in plain words", () => {
    assert.equal(jobsLabel(1), "1 job this month");
    assert.equal(jobsLabel(12), "12 jobs this month");
  });
});

describe("filterAgents", () => {
  const agents = [
    agent({ id: "frontend-friend", name: "Frontend Friend", openJobs: 1, linkedWorkspaces: ["pantry-pilot"], keywords: ["react"] }),
    agent({ id: "finance", name: "Finance", openJobs: 0, keywords: ["budget"] }),
  ];

  it("filters busy agents and matches a query", () => {
    assert.equal(filterAgents(agents, { status: "busy", workspace: "all", query: "" }).map((entry) => entry.id).join(), "frontend-friend");
    assert.equal(filterAgents(agents, { status: "all", workspace: "all", query: "budget" }).map((entry) => entry.id).join(), "finance");
    assert.equal(filterAgents(agents, { status: "all", workspace: "pantry-pilot", query: "" }).map((entry) => entry.id).join(), "frontend-friend");
  });
});

function lesson(id: string, status: AgentLesson["status"], createdAt: string): AgentLesson {
  return { id, text: `Lesson ${id} with enough words.`, status, sourceType: "manual", createdAt };
}

describe("splitLessons", () => {
  const lessons = [
    lesson("old-active", "active", "2026-01-01T00:00:00.000Z"),
    lesson("old-proposed", "proposed", "2026-01-02T00:00:00.000Z"),
    lesson("new-active", "active", "2026-03-01T00:00:00.000Z"),
    lesson("new-proposed", "proposed", "2026-03-02T00:00:00.000Z"),
  ];

  it("splits proposed from active, newest first", () => {
    const { proposed, active } = splitLessons(lessons);
    assert.deepEqual(proposed.map((entry) => entry.id), ["new-proposed", "old-proposed"]);
    assert.deepEqual(active.map((entry) => entry.id), ["new-active", "old-active"]);
  });

  it("does not change the input", () => {
    const before = lessons.map((entry) => entry.id);
    splitLessons(lessons);
    sortLessonsNewestFirst(lessons);
    assert.deepEqual(lessons.map((entry) => entry.id), before);
  });

  it("handles no lessons", () => {
    assert.deepEqual(splitLessons([]), { proposed: [], active: [] });
    assert.deepEqual(sortLessonsNewestFirst([]), []);
  });
});

describe("lesson response shapes", () => {
  // Mirrors what server/agents/routes.ts sends for PATCH and DELETE.
  it("parses the PATCH response", () => {
    const lesson = {
      id: "l1",
      text: "Keep commits small, because review is slow.",
      status: "active",
      sourceType: "manual",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    assert.equal(AgentLessonResponseSchema.safeParse({ lesson }).success, true);
    assert.equal(AgentLessonResponseSchema.safeParse({ agent: {} }).success, false);
  });

  it("parses the DELETE response", () => {
    assert.equal(AgentLessonDeleteResponseSchema.safeParse({ ok: true }).success, true);
    assert.equal(AgentLessonDeleteResponseSchema.safeParse({}).success, false);
  });
});

describe("csv helpers", () => {
  it("round-trips a list", () => {
    assert.deepEqual(parseCsv("react, next, expo"), ["react", "next", "expo"]);
    assert.equal(csv(["haiku", "sonnet"]), "haiku, sonnet");
  });
});
