/**
 * Who has the floor on a live call. GPT-Live has no confirmed "speech
 * started" event, so loudness and how recently transcript pieces arrived
 * decide.
 */

export type LiveActivity = "speaking" | "listening" | "working" | "idle";

export const SPEAKING_LEVEL = 0.04;
export const LISTENING_LEVEL = 0.06;
export const SAID_HOLD_MS = 400;
export const HEARD_HOLD_MS = 600;

export interface LiveSignals {
  now: number;
  /** Loudness 0..1 of your microphone (0 while muted). */
  micLevel: number;
  /** Loudness 0..1 of GPT-Live's audio. */
  remoteLevel: number;
  /** When the last piece of each transcript arrived; undefined if none yet. */
  lastHeardAt?: number;
  lastSaidAt?: number;
  /** A delegated request is with the backend and has not been answered. */
  working: boolean;
}

export function inferLiveActivity(signals: LiveSignals): LiveActivity {
  const { now, micLevel, remoteLevel, lastHeardAt, lastSaidAt, working } = signals;
  if (remoteLevel > SPEAKING_LEVEL || (lastSaidAt !== undefined && now - lastSaidAt < SAID_HOLD_MS)) return "speaking";
  if (micLevel > LISTENING_LEVEL || (lastHeardAt !== undefined && now - lastHeardAt < HEARD_HOLD_MS)) return "listening";
  return working ? "working" : "idle";
}
