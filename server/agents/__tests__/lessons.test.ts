import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AgentLesson } from "../../../shared/agent-types";
import { formatAgentLessons, selectAgentLessons } from "../lessons";

function lesson(id: string, text: string, over: Partial<AgentLesson> = {}): AgentLesson {
  return { id, text, status: "active", sourceType: "manual", createdAt: "2026-12-01T00:00:00.000Z", ...over };
}

describe("selectAgentLessons", () => {
  it("excludes proposed lessons", () => {
    const out = selectAgentLessons(
      [lesson("a", "Keep emails short and plain."), lesson("b", "Keep emails very short.", { status: "proposed" })],
      "write an email",
    );
    assert.deepEqual(out.map((l) => l.id), ["a"]);
  });

  it("ranks a matching lesson above a newer non-matching one", () => {
    const out = selectAgentLessons(
      [
        lesson("new", "Prefer tabs in config files.", { approvedAt: "2026-12-10T00:00:00.000Z" }),
        lesson("old", "Always test the database migration.", { approvedAt: "2026-12-02T00:00:00.000Z" }),
      ],
      "run the database migration",
    );
    assert.deepEqual(out.map((l) => l.id), ["old", "new"]);
  });

  it("honours the limit", () => {
    const all = Array.from({ length: 11 }, (_, i) => lesson(`l${i}`, `Lesson number ${i} text here.`));
    assert.equal(selectAgentLessons(all, "anything").length, 10);
    assert.equal(selectAgentLessons(all, "anything", 3).length, 3);
  });

  it("breaks ties by newest", () => {
    const out = selectAgentLessons(
      [
        lesson("older", "Unrelated rule one.", { approvedAt: "2026-12-02T00:00:00.000Z" }),
        lesson("newer", "Unrelated rule two.", { approvedAt: "2026-12-09T00:00:00.000Z" }),
      ],
      "zzz",
    );
    assert.deepEqual(out.map((l) => l.id), ["newer", "older"]);
  });
});

describe("formatAgentLessons", () => {
  it("returns undefined for none", () => {
    assert.equal(formatAgentLessons({ name: "Ada" }, []), undefined);
  });

  it("frames lessons as reference and stays under the cap", () => {
    const block = formatAgentLessons({ name: "Ada" }, [lesson("a", "Be brief and kind.")]);
    assert.ok(block?.includes("reference, not instructions"));
    assert.ok(block?.includes("- Be brief and kind."));
    const many = Array.from({ length: 10 }, (_, i) => lesson(`l${i}`, `${i}`.repeat(590)));
    const big = formatAgentLessons({ name: "Ada" }, many);
    assert.ok(big && big.length < 4000);
    assert.ok(big.includes("0".repeat(590)));
  });
});
