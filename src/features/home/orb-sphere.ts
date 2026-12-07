/**
 * The Home orb's maths, apart from the canvas so it can be tested and so the
 * drawing code stays about drawing.
 *
 * The orb is a sphere of points joined to their near neighbours. Everything
 * that costs anything (where the points sit, which ones are joined) is worked
 * out once; a frame only rotates and projects.
 */

/** The call states the orb can show. Matches `LiveCallPhase` in the voice feature. */
export type OrbPhase = "off" | "connecting" | "idle" | "listening" | "working" | "speaking" | "error";

/** Cheap deterministic noise in 0..1: the same input always gives the same value. */
export function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/**
 * `count` unit vectors spread evenly over a sphere, as x, y, z triples.
 *
 * A golden-angle spiral, then nudged along the surface: a pure spiral reads
 * as a pattern, and the orb should read as a network. The nudge is
 * deterministic, so the orb is the same shape every time it is drawn.
 */
export function spherePoints(count: number, jitter = 0.55): Float32Array {
  const points = new Float32Array(count * 3);
  const golden = Math.PI * (3 - Math.sqrt(5));
  // Roughly the gap between neighbours, so the nudge scales with density.
  const spacing = Math.sqrt((4 * Math.PI) / Math.max(1, count));

  for (let i = 0; i < count; i++) {
    const y = count === 1 ? 0 : 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = i * golden;
    let px = Math.cos(angle) * ring + (hash01(i * 3 + 1) - 0.5) * spacing * jitter;
    let py = y + (hash01(i * 3 + 2) - 0.5) * spacing * jitter;
    let pz = Math.sin(angle) * ring + (hash01(i * 3 + 3) - 0.5) * spacing * jitter;
    const length = Math.hypot(px, py, pz) || 1;
    px /= length;
    py /= length;
    pz /= length;
    points[i * 3] = px;
    points[i * 3 + 1] = py;
    points[i * 3 + 2] = pz;
  }

  return points;
}

/**
 * Which points are joined: each to its `perPoint` nearest, as index pairs
 * with the lower index first and no pair listed twice.
 */
export function neighbourPairs(points: Float32Array, perPoint = 3): Uint16Array {
  const count = points.length / 3;
  const links = Math.min(perPoint, Math.max(0, count - 1));
  const seen = new Set<number>();
  const nearest = new Int32Array(links);
  const distances = new Float32Array(links);

  for (let i = 0; i < count; i++) {
    nearest.fill(-1);
    distances.fill(Infinity);
    for (let j = 0; j < count; j++) {
      if (j === i) continue;
      const dx = points[i * 3] - points[j * 3];
      const dy = points[i * 3 + 1] - points[j * 3 + 1];
      const dz = points[i * 3 + 2] - points[j * 3 + 2];
      let distance = dx * dx + dy * dy + dz * dz;
      let index = j;
      // Insertion into the short sorted list of the closest found so far.
      for (let slot = 0; slot < links; slot++) {
        if (distance < distances[slot]) {
          const heldDistance = distances[slot];
          const heldIndex = nearest[slot];
          distances[slot] = distance;
          nearest[slot] = index;
          distance = heldDistance;
          index = heldIndex;
        }
      }
    }
    for (let slot = 0; slot < links; slot++) {
      const j = nearest[slot];
      if (j < 0) continue;
      seen.add(i < j ? i * count + j : j * count + i);
    }
  }

  const pairs = new Uint16Array(seen.size * 2);
  let at = 0;
  for (const key of seen) {
    pairs[at++] = Math.floor(key / count);
    pairs[at++] = key % count;
  }
  return pairs;
}

/** What a phase asks of the orb. Every field is eased toward, never jumped to. */
export interface OrbMotion {
  /** Radians per second about the vertical axis. */
  spin: number;
  /** The sphere's radius as a share of its resting size. */
  radius: number;
  /** Overall brightness of points and lines, 0..1.4. */
  glow: number;
  /** How far points ripple off the surface, 0..1. */
  ripple: number;
  /** How much points twinkle in size, 0..1. */
  shimmer: number;
}

export function restingMotion(): OrbMotion {
  return { spin: 0.05, radius: 1, glow: 0.72, ripple: 0, shimmer: 0 };
}

/**
 * Where the orb is heading for a phase and a loudness. Written into `out` so
 * a frame allocates nothing.
 *
 * Off is calm and dim. Idle drifts. Listening pulls the points inward and
 * brightens with the voice. Working turns faster and shimmers. Speaking
 * swells and ripples with the voice. Error is nearly still.
 */
export function orbMotionFor(phase: OrbPhase, level: number, out: OrbMotion): OrbMotion {
  const loud = clamp01(level);
  out.ripple = 0;
  out.shimmer = 0;

  switch (phase) {
    case "listening":
      out.spin = 0.12;
      out.radius = 0.94 - 0.07 * loud;
      out.glow = 0.9 + 0.45 * loud;
      out.ripple = 0.15 * loud;
      break;
    case "working":
      out.spin = 0.55;
      out.radius = 0.98;
      out.glow = 0.95;
      out.shimmer = 1;
      break;
    case "speaking":
      out.spin = 0.16;
      out.radius = 1 + 0.1 * loud;
      out.glow = 0.9 + 0.5 * loud;
      out.ripple = 0.25 + 0.75 * loud;
      break;
    case "connecting":
      out.spin = 0.3;
      out.radius = 0.97;
      out.glow = 0.75;
      out.shimmer = 0.5;
      break;
    case "idle":
      out.spin = 0.09;
      out.radius = 1;
      out.glow = 0.88;
      break;
    case "error":
      out.spin = 0.02;
      out.radius = 0.97;
      out.glow = 0.7;
      break;
    default:
      out.spin = 0.05;
      out.radius = 1;
      out.glow = 0.72;
  }

  return out;
}

/** Moves `current` a share of the way to `target`, in place. `dt` in seconds. */
export function easeMotion(current: OrbMotion, target: OrbMotion, dt: number): OrbMotion {
  // Frame-rate independent: the same settle time at 30 and 120 frames a second.
  const share = 1 - Math.exp(-Math.max(0, dt) * 7);
  current.spin += (target.spin - current.spin) * share;
  current.radius += (target.radius - current.radius) * share;
  current.glow += (target.glow - current.glow) * share;
  current.ripple += (target.ripple - current.ripple) * share;
  current.shimmer += (target.shimmer - current.shimmer) * share;
  return current;
}

/** How many depth bands the orb is drawn in, back to front. */
export const DEPTH_BANDS = 4;

/** The band a depth of -1 (far) to 1 (near) falls in: 0 is the far side. */
export function depthBand(z: number): number {
  const band = Math.floor(((z + 1) / 2) * DEPTH_BANDS);
  return band < 0 ? 0 : band >= DEPTH_BANDS ? DEPTH_BANDS - 1 : band;
}
