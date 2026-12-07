import { createContext, useContext } from "react";
import type { ModelRouteDecision } from "@shared/model-routing-types";

/** What a page may know about, and do with, the GPT-Live call. */

export type LiveCallPhase = "off" | "connecting" | "idle" | "listening" | "working" | "speaking" | "error";

export interface LiveCallApi {
  /** Voice is switched on and the server has an OpenAI key. */
  available: boolean;
  phase: LiveCallPhase;
  start: () => Promise<void>;
  stop: () => void;
  muted: boolean;
  setMuted: (on: boolean) => void;
  /** Loudness 0..1 of whoever is talking (mic while listening, GPT-Live while speaking). */
  level: number;
  /** The last thing you said, as GPT-Live heard it. */
  heard: string;
  /** The last thing GPT-Live said. */
  said: string;
  /** Jev's decision for the last delegated request. */
  route?: ModelRouteDecision;
  error?: string;
  /** Seconds since the call started; 0 when off. */
  seconds: number;
}

export const LiveCallContext = createContext<LiveCallApi | null>(null);

export function useLiveCall(): LiveCallApi {
  const value = useContext(LiveCallContext);
  if (!value) throw new Error("useLiveCall must be used inside LiveCallProvider");
  return value;
}
