import { ModelRouteDecisionSchema, type ModelRouteDecision } from "@shared/model-routing-types";
import { LiveSessionSchema, VoiceStatusSchema, type LiveSession, type VoiceStatus } from "@shared/voice-types";

/**
 * The browser's side of voice. Audio goes to the server and comes back as
 * audio; the Fish Audio key never exists here.
 */

export class VoiceRequestError extends Error {
  constructor(
    message: string,
    readonly reason: string,
  ) {
    super(message);
    this.name = "VoiceRequestError";
  }
}

async function failureFrom(response: Response): Promise<VoiceRequestError> {
  const body = (await response.json().catch(() => null)) as { error?: string; reason?: string } | null;
  return new VoiceRequestError(body?.error ?? "Voice failed.", body?.reason ?? "failed");
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new VoiceRequestError("The AgentOS data adapter is not responding. Is it running?", "offline");
  }
  if (!response.ok) throw await failureFrom(response);
  return response;
}

export async function getVoiceStatus(): Promise<VoiceStatus> {
  const parsed = VoiceStatusSchema.safeParse(await (await call("/api/voice/status")).json());
  if (!parsed.success) throw new VoiceRequestError("Voice status was unreadable.", "failed");
  return parsed.data;
}

export async function setVoiceEnabled(enabled: boolean): Promise<VoiceStatus> {
  const response = await call("/api/voice/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  return VoiceStatusSchema.parse(await response.json());
}

export async function transcribeAudio(audio: Blob): Promise<string> {
  const response = await call("/api/voice/transcribe", {
    method: "POST",
    headers: { "Content-Type": audio.type || "audio/webm" },
    body: audio,
  });
  const body = (await response.json()) as { text?: unknown };
  if (typeof body.text !== "string" || !body.text.trim()) {
    throw new VoiceRequestError("Nothing was heard.", "empty");
  }
  return body.text;
}

/** Hermes' reply as Jarvis audio. */
export async function speakText(text: string): Promise<Blob> {
  const response = await call("/api/voice/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  return response.blob();
}

/**
 * What Hermes says a finished run produced, when the stream carried no text.
 * Read from the run itself, through the same adapter the Agent screen uses.
 */
export async function fetchRunOutput(runId: string): Promise<string | undefined> {
  const response = await call(`/api/agent/runs/${encodeURIComponent(runId)}`);
  const body = (await response.json()) as { output?: unknown };
  return typeof body.output === "string" && body.output.trim() ? body.output : undefined;
}

/**
 * Starts a GPT-Live call: our WebRTC offer goes to the server, which adds the
 * OpenAI key and returns OpenAI's answer.
 */
export async function startLiveSession(sdp: string): Promise<LiveSession> {
  const response = await call("/api/voice/live/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sdp }),
  });
  const parsed = LiveSessionSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new VoiceRequestError("The live call answer was unreadable.", "failed");
  return parsed.data;
}

/** Jev's choice of model for something said on a live call. */
export async function profileLiveRequest(text: string): Promise<ModelRouteDecision> {
  const response = await call("/api/voice/live/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  const parsed = ModelRouteDecisionSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new VoiceRequestError("The model decision was unreadable.", "failed");
  return parsed.data;
}
