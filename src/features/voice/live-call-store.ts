import { createContext, useContext } from "react";
import type { ModelRouteDecision } from "@shared/model-routing-types";

/**
 * What a page may know about, and do with, GPT-Live: Jarvis's voice.
 *
 * You talk only while you hold Control (or after a tap on a talk button, until
 * the next tap). The line opens on the first press, stays open between turns,
 * and hangs itself up when it has been quiet for a while.
 */

export type LiveCallPhase = "off" | "connecting" | "idle" | "listening" | "working" | "speaking" | "error";

export interface LiveCallApi {
  /** Voice is switched on and the server has an OpenAI key. */
  available: boolean;
  phase: LiveCallPhase;
  /** The microphone is open to GPT-Live: Control is held, or a tap turned it on. */
  holding: boolean;
  /** Opens the microphone, connecting first if the line is down. */
  beginTalk: () => void;
  /** Closes the microphone. GPT-Live answers what it heard. */
  endTalk: () => void;
  /** Tap to talk, tap again to send. */
  toggleTalk: () => void;
  /** Hangs up now. With nothing on, clears a failed call's message. */
  stop: () => void;
  /** Loudness 0..1 of whoever is talking (mic while listening, GPT-Live while speaking). */
  level: number;
  /** The last thing you said, as GPT-Live heard it. */
  heard: string;
  /** The last thing GPT-Live said. */
  said: string;
  /** Jev's decision for the last delegated request. */
  route?: ModelRouteDecision;
  error?: string;
  /** Seconds since the line opened; 0 when off. */
  seconds: number;
}

export const LiveCallContext = createContext<LiveCallApi | null>(null);

export function useLiveCall(): LiveCallApi {
  const value = useContext(LiveCallContext);
  if (!value) throw new Error("useLiveCall must be used inside LiveCallProvider");
  return value;
}

/** For shared chrome (the launcher, the shell menu) that may render outside the provider. */
export function useOptionalLiveCall(): LiveCallApi | null {
  return useContext(LiveCallContext);
}
