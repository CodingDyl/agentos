import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { briefCount, defaultPlan, planChangeState, planFromRun, planProblem, planValues, SOFTWARE_BRIEF_MAX } from "../plan-model";

const stage = (id: string, status: string, approvedRevision?: number) => ({ id, status, attempts: 0, revision: 1, approvedRevision }) as never;

describe("planValues", () => {
  it("sends the website ticks and no prompt", () => {
    const plan = { ...defaultPlan(), softwareBrief: "typed under software, then switched away" };
    assert.deepEqual(planValues(plan), { buildMode: "website", referenceAssetIds: [], requiredFunctions: ["contact_form"] });
  });
  it("preselects contact form, crm, quotes and booking for the CRM mode", () => {
    assert.deepEqual(planValues({ ...defaultPlan(), mode: "website_crm" }).requiredFunctions, ["contact_form", "crm", "quotes", "booking"]);
  });
  it("sends the trimmed prompt and no features for software", () => {
    const values = planValues({ ...defaultPlan(), mode: "software", softwareBrief: "  A quote builder.  " });
    assert.deepEqual(values, { buildMode: "software", referenceAssetIds: [], requiredFunctions: [], softwareBrief: "A quote builder." });
  });
  it("never sends a feature the mode does not offer", () => {
    const plan = defaultPlan();
    plan.features.website = ["contact_form", "crm"];
    assert.deepEqual(planValues(plan).requiredFunctions, ["contact_form"]);
  });
  it("keeps each mode's ticks and the prompt when the mode changes", () => {
    let plan = { ...defaultPlan(), softwareBrief: "kept" };
    plan.features.website = ["blog"];
    plan = { ...plan, mode: "software" };
    plan = { ...plan, mode: "website" };
    assert.deepEqual(planValues(plan).requiredFunctions, ["blog"]);
    assert.equal(plan.softwareBrief, "kept");
  });
  it("carries the references in every mode", () => {
    for (const mode of ["website", "website_crm", "software"] as const) {
      assert.deepEqual(planValues({ ...defaultPlan(), mode, softwareBrief: "x", referenceAssetIds: ["a", "b"] }).referenceAssetIds, ["a", "b"]);
    }
  });
});

describe("planProblem", () => {
  it("asks for the prompt only in software mode", () => {
    assert.equal(planProblem({ ...defaultPlan(), mode: "software", softwareBrief: "   " }), "Describe the software you want built.");
    assert.equal(planProblem({ ...defaultPlan(), mode: "software", softwareBrief: "ok" }), undefined);
    assert.equal(planProblem(defaultPlan()), undefined);
  });
});

describe("planFromRun", () => {
  it("starts the editor from the run's mode, ticks, prompt and references", () => {
    const plan = planFromRun({ buildMode: "website_crm", requiredFunctions: ["crm"], softwareBrief: undefined, referenceAssetIds: ["a"] });
    assert.equal(plan.mode, "website_crm");
    assert.deepEqual(plan.features.website_crm, ["crm"]);
    assert.deepEqual(plan.features.website, ["contact_form"]);
    assert.deepEqual(plan.referenceAssetIds, ["a"]);
  });
});

describe("briefCount", () => {
  it("warns near the limit", () => {
    assert.equal(briefCount("abc").near, false);
    assert.equal(briefCount("a".repeat(7000)).near, true);
    assert.match(briefCount("a".repeat(10)).label, new RegExp(`of ${SOFTWARE_BRIEF_MAX.toLocaleString("en")}`));
  });
});

describe("planChangeState", () => {
  const base = [stage("research", "complete"), stage("hero", "awaiting_approval"), stage("functions", "not_started")];
  it("lets an old run with an unapproved hero start from storyboards", () => {
    const state = planChangeState({ stages: base });
    assert.equal(state.allowed, true);
    assert.equal(state.canStartStoryboards, true);
  });
  it("refuses while a stage is working", () => {
    const state = planChangeState({ stages: [...base, stage("build", "in_progress")] });
    assert.equal(state.allowed, false);
    assert.match(state.reason ?? "", /working/);
  });
  it("refuses once the features are approved", () => {
    assert.equal(planChangeState({ stages: [stage("research", "complete"), stage("functions", "complete", 1)] }).allowed, false);
  });
  it("does not offer storyboards after the hero is approved, or when the run has them", () => {
    assert.equal(planChangeState({ stages: [stage("research", "complete"), stage("hero", "complete", 1)] }).canStartStoryboards, false);
    assert.equal(planChangeState({ stages: [...base, stage("storyboard", "complete", 1)] }).canStartStoryboards, false);
  });
});
