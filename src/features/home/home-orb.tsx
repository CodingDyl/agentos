import { useEffect, useRef } from "react";
import { DEPTH_BANDS, depthBand, easeMotion, hash01, neighbourPairs, orbMotionFor, restingMotion, spherePoints, type OrbPhase } from "./orb-sphere";

/**
 * The Home orb: a slowly turning sphere of points joined to their near
 * neighbours, with a soft glow behind it. It swells, tightens, quickens and
 * ripples with the live call.
 *
 * The canvas is decoration: the state is also said in words beside it, so it
 * is hidden from assistive technology. Live values are read from a ref inside
 * one animation loop, so a change in loudness never re-renders React. The loop
 * stops while the tab is hidden, while motion is paused, and under reduced
 * motion, where one still frame is drawn per change instead.
 */

const POINTS = 560;
/** Mint, pushed a little warmer and brighter than `--accent` so it reads as lit. */
const LIVE = "178, 240, 196";
const LINE = "157, 219, 189";
/** `--status-error`. */
const ERROR = "244, 163, 168";
const LIVE_RGB = `rgb(${LIVE})`;
const LINE_RGB = `rgb(${LINE})`;
const ERROR_RGB = `rgb(${ERROR})`;
const TILT = 0.38;
const TILT_COS = Math.cos(TILT);
const TILT_SIN = Math.sin(TILT);

// Worked out once for every orb on the page: the shape never changes.
const SPHERE = spherePoints(POINTS);
const PAIRS = neighbourPairs(SPHERE, 4);
const SEEDS = Float32Array.from({ length: POINTS }, (_, index) => hash01(index * 7 + 5) * Math.PI * 2);

export interface HomeOrbProps {
  phase: OrbPhase;
  /** Loudness of whoever is talking, 0..1. Read every frame without re-rendering. */
  level: number;
  /** Holds the orb still on one frame. */
  paused?: boolean;
  className?: string;
}

export function HomeOrb({ phase, level, paused = false, className }: HomeOrbProps) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ phase, level, paused });
  /** Lets React ask the loop for a frame when a prop changes while it is stopped. */
  const redraw = useRef<() => void>(() => undefined);

  useEffect(() => {
    live.current = { phase, level, paused };
    redraw.current();
  }, [phase, level, paused]);

  useEffect(() => {
    const holder = frame.current;
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!holder || !element || !context) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Scratch space reused by every frame.
    const screenX = new Float32Array(POINTS);
    const screenY = new Float32Array(POINTS);
    const depth = new Float32Array(POINTS);
    const band = new Uint8Array(POINTS);
    const motion = restingMotion();
    const target = restingMotion();

    let size = 0;
    let glowLive: CanvasGradient | undefined;
    let glowError: CanvasGradient | undefined;
    let angle = 0.6;
    let clock = 0;
    let last = 0;
    let handle = 0;
    let settled = false;

    const still = () => reduced.matches || live.current.paused;

    const measure = () => {
      const box = Math.floor(Math.min(holder.clientWidth, holder.clientHeight));
      if (box <= 0) return;
      // Two device pixels per CSS pixel is as sharp as a point of this size gets.
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      size = box;
      element.width = Math.round(box * ratio);
      element.height = Math.round(box * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const centre = box / 2;
      const halo = (tint: string) => {
        const gradient = context.createRadialGradient(centre, centre, 0, centre, centre, centre);
        gradient.addColorStop(0, `rgba(${tint}, 0.34)`);
        gradient.addColorStop(0.5, `rgba(${tint}, 0.12)`);
        gradient.addColorStop(1, `rgba(${tint}, 0)`);
        return gradient;
      };
      glowLive = halo(LIVE);
      glowError = halo(ERROR);
    };

    const paint = () => {
      if (size <= 0) return;
      const { phase: now } = live.current;
      const failed = now === "error";
      const pointColour = failed ? ERROR_RGB : LIVE_RGB;
      const lineColour = failed ? ERROR_RGB : LINE_RGB;
      const centre = size / 2;
      const radius = size * 0.42 * motion.radius;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      context.clearRect(0, 0, size, size);

      // The glow behind: cached gradients, faded by how lit the orb is.
      const halo = failed ? glowError : glowLive;
      if (halo) {
        context.globalAlpha = Math.min(1, 0.5 + motion.glow * 0.5);
        context.fillStyle = halo;
        context.fillRect(0, 0, size, size);
        context.globalAlpha = 1;
      }

      for (let i = 0; i < POINTS; i++) {
        const x = SPHERE[i * 3];
        const y = SPHERE[i * 3 + 1];
        const z = SPHERE[i * 3 + 2];
        // Turn about the vertical axis, then lean the axis toward the viewer.
        const turnedX = x * cos + z * sin;
        const turnedZ = z * cos - x * sin;
        const leanedY = y * TILT_COS - turnedZ * TILT_SIN;
        const leanedZ = y * TILT_SIN + turnedZ * TILT_COS;
        // A wave running down the sphere, as deep as the voice is loud.
        const lift = 1 + motion.ripple * 0.07 * Math.sin(y * 5.5 - clock * 4.2 + SEEDS[i] * 0.35);
        const perspective = 1 + leanedZ * 0.16;
        screenX[i] = centre + turnedX * radius * lift * perspective;
        screenY[i] = centre + leanedY * radius * lift * perspective;
        depth[i] = leanedZ;
        band[i] = depthBand(leanedZ);
      }

      context.lineWidth = 1;
      // Light adds up where points and links cross, so the near side reads as lit.
      context.globalCompositeOperation = "lighter";
      for (let layer = 0; layer < DEPTH_BANDS; layer++) {
        const near = layer / (DEPTH_BANDS - 1);

        // Fixed colours faded with globalAlpha: a frame builds no strings.
        context.strokeStyle = lineColour;
        context.globalAlpha = Math.min(0.8, (0.1 + near * 0.32) * motion.glow);
        context.beginPath();
        for (let p = 0; p < PAIRS.length; p += 2) {
          const a = PAIRS[p];
          const b = PAIRS[p + 1];
          // A link belongs to the layer of its far end, so it never draws over nearer points.
          if (Math.min(band[a], band[b]) !== layer) continue;
          context.moveTo(screenX[a], screenY[a]);
          context.lineTo(screenX[b], screenY[b]);
        }
        context.stroke();

        context.fillStyle = pointColour;
        context.globalAlpha = Math.min(1, (0.4 + near * 0.6) * motion.glow);
        context.beginPath();
        for (let i = 0; i < POINTS; i++) {
          if (band[i] !== layer) continue;
          const twinkle = 1 + motion.shimmer * 0.55 * Math.sin(clock * 5 + SEEDS[i]);
          const dot = Math.max(0.5, (0.7 + (depth[i] + 1) * 0.55) * twinkle * (size / 520 + 0.35));
          context.moveTo(screenX[i] + dot, screenY[i]);
          context.arc(screenX[i], screenY[i], dot, 0, Math.PI * 2);
        }
        context.fill();
      }
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      handle = 0;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      orbMotionFor(live.current.phase, live.current.level, target);

      if (still()) {
        // One settled frame: the state shows, nothing moves.
        easeMotion(motion, target, 1);
        paint();
        return;
      }

      easeMotion(motion, target, settled ? dt : 1);
      settled = true;
      angle += motion.spin * dt;
      clock += dt;
      paint();
      handle = requestAnimationFrame(tick);
    };

    const start = () => {
      if (handle || document.hidden) return;
      last = 0;
      handle = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (handle) cancelAnimationFrame(handle);
      handle = 0;
    };

    const onVisibility = () => (document.hidden ? stop() : start());
    const onMotionPreference = () => start();
    const observer = new ResizeObserver(() => {
      measure();
      if (handle === 0) start();
    });

    redraw.current = start;
    measure();
    start();
    observer.observe(holder);
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", onMotionPreference);

    return () => {
      stop();
      redraw.current = () => undefined;
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", onMotionPreference);
    };
  }, []);

  return (
    <div ref={frame} className={className} aria-hidden="true">
      <canvas ref={canvas} className="home-orb-canvas" />
    </div>
  );
}
