import { z } from "zod";
import type { LiveSession } from "../../shared/voice-types";
import { VoiceError } from "./fish";

/**
 * The only place the OpenAI key is used for a GPT-Live call. The browser sends
 * its WebRTC offer here; the key is added on the server and only OpenAI's
 * answer goes back. Neither the key nor the SDP is ever logged.
 *
 * GPT-Live only talks. Anything that needs data, an action or thought is
 * delegated to the browser (`delegation: { type: "client" }`), which sends it
 * through the existing Jarvis pipeline.
 */

const LIVE_SESSIONS_URL = "https://api.openai.com/v1/live/sessions";
const DEFAULT_MODEL = "gpt-live-1.1";
const DEFAULT_VOICE = "marin";
const SESSION_TIMEOUT_MS = 20_000;
/** How much of OpenAI's own error text is passed on. */
const ERROR_DETAIL_CHARS = 200;

export const LIVE_INSTRUCTIONS =
  "You are Jarvis, the voice of AgentOS, the owner's personal command centre. " +
  "Be warm and quick, with a touch of dry wit, and address the owner as sir. " +
  "Speak the way a person talks: one to three short sentences, with no markdown, lists or headings. " +
  "Answer greetings and small talk yourself. " +
  "For anything that needs the owner's data (mail, calendar, tasks, projects, money, memory), any action, " +
  "or real thinking, delegate to the backend and wait for its answer. " +
  "Never invent facts or results, and never say something was done before the backend says so. " +
  "While you wait you may say one short acknowledgement. " +
  "When the backend's answer arrives, say it plainly in your own words.";

const LiveAnswerSchema = z.object({
  session: z.object({ id: z.string().optional() }).optional(),
  transport: z.object({ sdp: z.string().min(1) }),
});

function apiKey(): string | undefined {
  return process.env.OPENAI_API_KEY?.trim() || undefined;
}

export function isLiveConfigured(): boolean {
  return apiKey() !== undefined;
}

export function liveModel(): string {
  return process.env.OPENAI_LIVE_MODEL?.trim() || DEFAULT_MODEL;
}

export function liveVoice(): string {
  return process.env.OPENAI_LIVE_VOICE?.trim() || DEFAULT_VOICE;
}

/** What OpenAI said was wrong, in a line: its `error.message` if it sent one, else the raw text. */
async function readErrorDetail(response: Response, key: string): Promise<string> {
  const raw = (await response.text().catch(() => "")).trim();
  if (!raw) return "";

  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: unknown } | string };
    const message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message;
    if (typeof message === "string" && message.length > 0) detail = message;
  } catch {
    // Not JSON: fall through to the raw text.
  }
  // OpenAI can quote part of a key back. It must not travel any further.
  return detail.split(key).join("[key]").replace(/\s+/g, " ").slice(0, ERROR_DETAIL_CHARS);
}

/** Trades the browser's WebRTC offer for OpenAI's answer. `send` is injected in tests. */
export async function createLiveSession(offerSdp: string, send: typeof fetch = fetch): Promise<LiveSession> {
  const key = apiKey();
  if (!key) {
    throw new VoiceError("OPENAI_API_KEY is not set in .env.", "not-configured");
  }

  const model = liveModel();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await send(LIVE_SESSIONS_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          session: {
            model,
            instructions: LIVE_INSTRUCTIONS,
            delegation: { type: "client" },
            audio: { output: { voice: liveVoice() } },
          },
          transport: { type: "webrtc", sdp: offerSdp },
        }),
        signal: controller.signal,
      });
    } catch {
      throw new VoiceError("Could not reach OpenAI to start the live call.", "failed");
    }

    if (response.status === 401 || response.status === 403) {
      throw new VoiceError("OpenAI rejected the API key.", "unauthorized");
    }
    if (!response.ok) {
      const detail = await readErrorDetail(response, key);
      console.error(`[agentos] OpenAI live session responded ${response.status}${detail ? `: ${detail}` : ""}`);
      throw new VoiceError(`OpenAI responded with ${response.status}${detail ? `: ${detail}` : ""}.`, "failed");
    }

    const answer = LiveAnswerSchema.safeParse(await response.json().catch(() => undefined));
    if (!answer.success) {
      throw new VoiceError("OpenAI returned an unreadable answer for the live call.", "failed");
    }
    return { sdp: answer.data.transport.sdp, sessionId: answer.data.session?.id, model };
  } finally {
    clearTimeout(timer);
  }
}
