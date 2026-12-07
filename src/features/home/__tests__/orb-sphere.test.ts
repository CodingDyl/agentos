import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEPTH_BANDS, clamp01, depthBand, easeMotion, hash01, neighbourPairs, orbMotionFor, restingMotion, spherePoints } from "../orb-sphere";

describe("the Home orb's sphere", () => {
  it("puts every point on the unit sphere, the same way every time", () => {
    const points = spherePoints(420);
    assert.equal(points.length, 420 * 3);
    for (let i = 0; i < 420; i++) {
      const length = Math.hypot(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
      assert.ok(Math.abs(length - 1) < 1e-5, `point ${i} is ${length} from the centre`);
    }
    assert.deepEqual(spherePoints(420), points);
  });

  it("covers both halves of the sphere rather than bunching up", () => {
    const points = spherePoints(400);
    let top = 0;
    let front = 0;
    for (let i = 0; i < 400; i++) {
      if (points[i * 3 + 1] > 0) top++;
      if (points[i * 3 + 2] > 0) front++;
    }
    assert.ok(top > 170 && top < 230, `${top} of 400 in the top half`);
    assert.ok(front > 170 && front < 230, `${front} of 400 in the front half`);
  });

  it("joins each point to near neighbours once, lower index first", () => {
    const points = spherePoints(120);
    const pairs = neighbourPairs(points, 3);
    assert.ok(pairs.length / 2 >= 120 * 1.5, "every point has links");
    assert.ok(pairs.length / 2 <= 120 * 3, "no more than three each");
    const seen = new Set<string>();
    const linked = new Set<number>();
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i];
      const b = pairs[i + 1];
      assert.ok(a < b, "lower index first");
      assert.ok(!seen.has(`${a}:${b}`), "no pair twice");
      seen.add(`${a}:${b}`);
      linked.add(a);
      linked.add(b);
      const distance = Math.hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1], points[a * 3 + 2] - points[b * 3 + 2]);
      assert.ok(distance < 0.7, `a link spans ${distance}, which is not a neighbour`);
    }
    assert.equal(linked.size, 120);
  });

  it("handles a sphere too small to link", () => {
    assert.equal(neighbourPairs(spherePoints(1)).length, 0);
    assert.equal(neighbourPairs(spherePoints(2)).length, 2);
  });
});

describe("how a call phase moves the orb", () => {
  const at = (phase: Parameters<typeof orbMotionFor>[0], level = 0) => ({ ...orbMotionFor(phase, level, restingMotion()) });

  it("is calm and dim when no call is on, and brighter when idle on a call", () => {
    assert.deepEqual(at("off"), restingMotion());
    assert.ok(at("idle").glow > at("off").glow);
    assert.ok(at("idle").spin > at("off").spin);
  });

  it("pulls inward and brightens with the voice while listening", () => {
    assert.ok(at("listening", 0).radius < 1);
    assert.ok(at("listening", 1).radius < at("listening", 0).radius);
    assert.ok(at("listening", 1).glow > at("listening", 0).glow);
  });

  it("turns faster and shimmers while working", () => {
    assert.ok(at("working").spin > at("idle").spin * 3);
    assert.equal(at("working").shimmer, 1);
    assert.equal(at("idle").shimmer, 0);
  });

  it("swells and ripples with the voice while speaking", () => {
    assert.ok(at("speaking", 1).radius > at("speaking", 0).radius);
    assert.ok(at("speaking", 1).radius > 1);
    assert.ok(at("speaking", 1).ripple > at("speaking", 0).ripple);
  });

  it("never trusts a loudness outside 0..1", () => {
    assert.deepEqual(at("speaking", 9), at("speaking", 1));
    assert.deepEqual(at("listening", -4), at("listening", 0));
    assert.deepEqual(at("listening", Number.NaN), at("listening", 0));
    assert.equal(clamp01(0.4), 0.4);
  });

  it("clears ripple and shimmer left over from the phase before", () => {
    const motion = orbMotionFor("working", 0, restingMotion());
    orbMotionFor("idle", 0, motion);
    assert.equal(motion.shimmer, 0);
    assert.equal(motion.ripple, 0);
  });

  it("eases toward a phase without overshooting, and gets there", () => {
    const current = restingMotion();
    const target = at("working");
    easeMotion(current, target, 1 / 60);
    assert.ok(current.spin > restingMotion().spin && current.spin < target.spin);
    for (let i = 0; i < 240; i++) easeMotion(current, target, 1 / 60);
    assert.ok(Math.abs(current.spin - target.spin) < 1e-3);
    const still = { ...current };
    easeMotion(current, target, 0);
    assert.deepEqual(current, still);
  });
});

describe("drawing order", () => {
  it("bands depth from far to near and stays in range", () => {
    assert.equal(depthBand(-1), 0);
    assert.equal(depthBand(1), DEPTH_BANDS - 1);
    assert.equal(depthBand(-3), 0);
    assert.equal(depthBand(3), DEPTH_BANDS - 1);
    assert.ok(depthBand(0.1) > depthBand(-0.6));
  });

  it("keeps its noise deterministic and bounded", () => {
    assert.equal(hash01(7), hash01(7));
    for (let i = 0; i < 200; i++) assert.ok(hash01(i) >= 0 && hash01(i) < 1);
  });
});
