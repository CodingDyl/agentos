import { z } from "zod";

/**
 * What the browser may know about voice. Never the Fish Audio key: only
 * whether one is set.
 */
export const VoiceStatusSchema = z.object({
  /** The operator's own switch. Off means the mic and playback are hidden. */
  enabled: z.boolean(),
  /** A Fish Audio key exists on the server. */
  configured: z.boolean(),
  /** An OpenAI key exists on the server, so a GPT-Live call can start. */
  liveConfigured: z.boolean(),
});

export type VoiceStatus = z.infer<typeof VoiceStatusSchema>;

/** The browser's WebRTC offer for a GPT-Live call. The key stays on the server. */
export const LiveSessionInputSchema = z.object({ sdp: z.string().min(1).max(200_000) });

/** OpenAI's WebRTC answer, passed back to the browser. */
export const LiveSessionSchema = z.object({
  sdp: z.string().min(1),
  sessionId: z.string().optional(),
  model: z.string(),
});

export type LiveSession = z.infer<typeof LiveSessionSchema>;

/** What was said on a live call, for Jev to profile before it is handed off. */
export const LiveRouteInputSchema = z.object({ text: z.string().trim().min(1).max(2000) });

export const VoiceSettingsInputSchema = z.object({ enabled: z.boolean() });

export const VoiceSpeakInputSchema = z.object({
  text: z.string().trim().min(1).max(4000),
});

export type VoiceFailureReason = "not-configured" | "switched-off" | "unauthorized" | "failed" | "empty";

/**
 * How Hermes should sound when you *speak* to Jarvis. Sent ahead of spoken
 * messages only, so typed work on the Agent page keeps its normal voice.
 */
export const SPOKEN_STYLE =
  "(Spoken to Jarvis by voice. Reply as Jarvis: warm, quick, a touch of dry wit, and address me as sir. " +
  "Talk the way a person speaks: one to three short sentences unless I ask for detail, no markdown, lists or headings. " +
  "If you did something, say what in plain words.)";
