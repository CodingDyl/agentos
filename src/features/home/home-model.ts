import { MODEL_ROUTE_TASK_LABEL, type ModelRouteDecision, type ModelRouteSource } from "@shared/model-routing-types";
import type { VoiceStatus } from "@shared/voice-types";
import type { OrbPhase } from "./orb-sphere";

/**
 * What Home says, apart from how it looks: every word on the screen that is
 * decided by state is decided here, so it can be tested without a browser.
 */

/** Call length as mm:ss. Past an hour the minutes keep counting. */
export function formatCallTime(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(whole / 60);
  return `${String(minutes).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

/** A call is on from the moment it starts connecting until it ends or fails. */
export function isCallOn(phase: OrbPhase): boolean {
  return phase !== "off" && phase !== "error";
}

/**
 * A model id as a person says it: `claude-opus-5-5` is "opus 5.5", `sonnet`
 * is "sonnet". A trailing release date is dropped.
 */
export function shortModelName(model: string): string {
  const parts = model
    .trim()
    .replace(/^claude-/i, "")
    .split("-")
    .filter((part) => part && !/^\d{8}$/.test(part));
  const words: string[] = [];
  const version: string[] = [];
  for (const part of parts) {
    if (/^\d+$/.test(part)) version.push(part);
    else words.push(part);
  }
  const name = [...words, version.join(".")].filter(Boolean).join(" ");
  return name || model.trim();
}

/** The large word over the orb. While work is routed, it is the model doing it. */
export function orbWord(phase: OrbPhase, route?: Pick<ModelRouteDecision, "model">): string {
  switch (phase) {
    case "connecting":
      return "Connecting";
    case "listening":
      return "Listening";
    case "working":
      return route ? shortModelName(route.model) : "Working";
    case "speaking":
      return "Speaking";
    case "error":
      return "Error";
    default:
      return "Ready";
  }
}

/** The state in a sentence, for the status line under the orb. */
export function phaseSentence(phase: OrbPhase, error?: string): string {
  switch (phase) {
    case "connecting":
      return "Connecting the call";
    case "idle":
      return "On a call · waiting for you";
    case "listening":
      return "Listening to you";
    case "working":
      return "Working on it";
    case "speaking":
      return "Speaking";
    case "error":
      return error ? `Call failed · ${error}` : "Call failed";
    default:
      return "Ready · no call running";
  }
}

export const PHASE_CHIPS = [
  { phase: "idle", label: "Idle" },
  { phase: "listening", label: "Listening" },
  { phase: "working", label: "Working" },
  { phase: "speaking", label: "Speaking" },
] as const satisfies readonly { phase: OrbPhase; label: string }[];

/** Which chip is lit. None while no call is on: "idle" is a call state. */
export function currentChip(phase: OrbPhase): OrbPhase | undefined {
  if (phase === "connecting") return "idle";
  return PHASE_CHIPS.some((chip) => chip.phase === phase) ? phase : undefined;
}

const ROUTE_SOURCE_LABEL: Record<ModelRouteSource, string> = {
  jev: "Jev",
  // Said plainly: Jev did not make this call.
  heuristic: "Keyword match",
  tagged: "Tagged",
  override: "Named model",
};

/** Who decided, what kind of work it is, and which model got it. */
export function routeLine(route: ModelRouteDecision): string {
  return `${ROUTE_SOURCE_LABEL[route.source]} → ${MODEL_ROUTE_TASK_LABEL[route.taskType]} → ${route.model} · ${route.effort}`;
}

export type CallBlocker = "checking" | "status-unreadable" | "no-key" | "switched-off" | "unavailable";

/**
 * Why a live call cannot start, when it cannot. The missing key is named
 * first: switching voice on would not help without it.
 */
export function callBlocker({ available, voice, statusError }: { available: boolean; voice?: Pick<VoiceStatus, "enabled" | "liveConfigured">; statusError: boolean }): CallBlocker | undefined {
  if (available) return undefined;
  if (statusError) return "status-unreadable";
  if (!voice) return "checking";
  if (!voice.liveConfigured) return "no-key";
  if (!voice.enabled) return "switched-off";
  return "unavailable";
}

export const CALL_BLOCKER_TEXT: Record<CallBlocker, string> = {
  checking: "Checking voice…",
  "status-unreadable": "Voice status couldn't be read. Check that the AgentOS server is running.",
  "no-key": "Add OPENAI_API_KEY to .env and restart AgentOS.",
  "switched-off": "Voice is switched off. Switch it on to start a call.",
  unavailable: "A live call can't start right now.",
};

/** How many of `segments` are lit for a share of 0..1. Anything above zero lights one. */
export function meterSegments(fraction: number, segments: number): number {
  if (!Number.isFinite(fraction) || fraction <= 0) return 0;
  return Math.min(segments, Math.max(1, Math.round(fraction * segments)));
}

/** The clock's parts, zero-padded, in local time. */
export function clockParts(now: Date): { hours: string; minutes: string; seconds: string } {
  const pad = (value: number) => String(value).padStart(2, "0");
  return { hours: pad(now.getHours()), minutes: pad(now.getMinutes()), seconds: pad(now.getSeconds()) };
}
