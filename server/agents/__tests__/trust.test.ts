import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FrictionItem } from "../../../shared/friction-types";
import type { WorkerJob } from "../../../shared/worker-types";
import { reviewedJobs, trustForAgent } from "../trust";

function job(id: string, status: string, day: number, extra: Record<string, unknown> = {}): WorkerJob {
  const approved = status === "completed" ? { approvedAt: "2026-12-01T00:00:00.000Z" } : {};
  return {
    id,
    status,
    createdAt: new Date(Date.UTC(2026, 10, day)).toISOString(),
    ...approved,
    ...extra,
  } as unknown as WorkerJob;
}

function correction(jobId: string, type: string): FrictionItem {
  return { kind: "correction", source: { type, jobId, attempt: 1 } } as unknown as FrictionItem;
}

describe("trustForAgent", () => {
  it("counts an approved job with no correction as first time", () => {
    const trust = trustForAgent([job("a", "completed", 1)], []);
    assert.deepEqual(trust, { decided: 1, approvedFirstTime: 1, sentBack: 0, rejected: 0, window: 20 });
  });

  it("counts an approval after an owner send-back as sent back, not first time", () => {
    const trust = trustForAgent([job("a", "completed", 1)], [correction("a", "job-revision")]);
    assert.equal(trust.decided, 1);
    assert.equal(trust.sentBack, 1);
    assert.equal(trust.approvedFirstTime, 0);
  });

  it("counts a visual send-back as sent back", () => {
    assert.equal(trustForAgent([job("a", "completed", 1)], [correction("a", "visual-revision")]).sentBack, 1);
  });

  it("ignores the automatic review loop", () => {
    const trust = trustForAgent([job("a", "completed", 1, { revision: 2 })], []);
    assert.equal(trust.approvedFirstTime, 1);
    assert.equal(trust.sentBack, 0);
  });

  it("counts rejected jobs as decided and never first time", () => {
    const trust = trustForAgent([job("a", "rejected", 1), job("b", "rejected", 2)], [correction("a", "job-rejected")]);
    assert.deepEqual(trust, { decided: 2, approvedFirstTime: 0, sentBack: 0, rejected: 2, window: 20 });
  });

  it("ignores open jobs, unapproved completions and non-correction friction", () => {
    const jobs = [
      job("a", "running", 1),
      job("b", "awaiting_review", 2),
      job("c", "failed", 3),
      job("d", "completed", 4, { approvedAt: undefined }),
    ];
    const plain = { kind: "friction", source: { type: "job-revision", jobId: "d" } } as unknown as FrictionItem;
    assert.equal(trustForAgent(jobs, [plain]).decided, 0);
  });

  it("looks only at the newest jobs inside the window", () => {
    const jobs = [job("old", "rejected", 1), job("n1", "completed", 2), job("n2", "completed", 3), job("n3", "completed", 4)];
    const trust = trustForAgent(jobs, [correction("n1", "job-revision")], 3);
    assert.deepEqual(trust, { decided: 3, approvedFirstTime: 2, sentBack: 1, rejected: 0, window: 3 });
  });

  it("gives two agents their own exact figures from shared friction", () => {
    const all = [
      { ...job("a1", "completed", 1), agentId: "a" },
      { ...job("a2", "completed", 2), agentId: "a" },
      { ...job("b1", "completed", 1), agentId: "b" },
      { ...job("b2", "rejected", 2), agentId: "b" },
    ] as WorkerJob[];
    const friction = [correction("b1", "job-revision"), correction("b2", "job-rejected")];
    const of = (agentId: string) => trustForAgent(all.filter((j) => j.agentId === agentId), friction);
    assert.deepEqual(of("a"), { decided: 2, approvedFirstTime: 2, sentBack: 0, rejected: 0, window: 20 });
    assert.deepEqual(of("b"), { decided: 2, approvedFirstTime: 0, sentBack: 1, rejected: 1, window: 20 });
  });

  it("breaks createdAt ties on id at the window edge", () => {
    const jobs = [job("a", "completed", 1), job("b", "completed", 1)];
    const trust = trustForAgent(jobs, [correction("a", "job-revision")], 1);
    assert.deepEqual(trust, { decided: 1, approvedFirstTime: 1, sentBack: 0, rejected: 0, window: 1 });
    assert.deepEqual(trustForAgent([...jobs].reverse(), [correction("a", "job-revision")], 1), trust);
  });
});

describe("reviewedJobs", () => {
  it("flags each decided job first time or not, newest first", () => {
    const jobs = [job("a", "completed", 1), job("b", "completed", 2), job("c", "rejected", 3), job("d", "running", 4)].map(
      (j) => ({ ...j, objective: `Do ${j.id}`, project: "p", worker: "auto" }) as WorkerJob,
    );
    const out = reviewedJobs(jobs, [correction("b", "job-revision")]);
    assert.deepEqual(
      out.map((r) => [r.job.id, r.firstTime, r.job.href]),
      [
        ["c", false, "/workers/jobs/c"],
        ["b", false, "/workers/jobs/b"],
        ["a", true, "/workers/jobs/a"],
      ],
    );
  });
});
