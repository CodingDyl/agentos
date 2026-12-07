import { z } from "zod";

/**
 * The JSON events of a GPT-Live call, on the WebRTC data channel.
 *
 * Shapes come from OpenAI's docs as read on 2026-12-07 and were not tried
 * against the real API, so reading is forgiving: unknown events and fields of
 * the wrong type are ignored rather than failing the call.
 */

export type LiveEvent =
  | { type: "started" }
  /** A piece of what you said. */
  | { type: "heard"; delta: string }
  /** A piece of what GPT-Live said. */
  | { type: "said"; delta: string }
  /** GPT-Live wants the app to do the work. It carries no task text. */
  | { type: "delegation"; id: string }
  | { type: "closed"; reason: string }
  | { type: "error"; message: string };

const text = z.string().optional().catch(undefined);

const RawEventSchema = z.object({
  type: z.string(),
  delta: text,
  reason: text,
  delegation_id: text,
  delegation: z.object({ id: text }).optional().catch(undefined),
  error: z.object({ message: text, code: text }).optional().catch(undefined),
});

export function parseLiveEvent(raw: string): LiveEvent | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const parsed = RawEventSchema.safeParse(json);
  if (!parsed.success) return undefined;
  const event = parsed.data;

  switch (event.type) {
    case "session.started":
      return { type: "started" };
    case "session.input_transcript.delta":
      return event.delta ? { type: "heard", delta: event.delta } : undefined;
    case "session.output_transcript.delta":
      return event.delta ? { type: "said", delta: event.delta } : undefined;
    case "session.delegation.created": {
      const id = event.delegation?.id ?? event.delegation_id;
      return id ? { type: "delegation", id } : undefined;
    }
    case "session.closed":
      return { type: "closed", reason: event.reason ?? "" };
    case "error":
      return { type: "error", message: event.error?.message || event.error?.code || "GPT-Live reported an error." };
    default:
      return undefined;
  }
}

/** Commentary is capped near 500 tokens; this many characters stays under it. */
export const COMMENTARY_MAX_CHARS = 1800;

/** Cuts long text at the last sentence end that fits, else the last word. */
export function clipCommentary(content: string, max = COMMENTARY_MAX_CHARS): string {
  const whole = content.trim();
  if (whole.length <= max) return whole;
  const head = whole.slice(0, max);
  const sentences = head.match(/^[\s\S]*[.!?](?=\s)/);
  if (sentences) return sentences[0];
  const space = head.lastIndexOf(" ");
  return space > 0 ? head.slice(0, space) : head;
}

function eventId(): string {
  return `evt_${crypto.randomUUID()}`;
}

/** The backend's answer, for GPT-Live to say in its own words. */
export function commentaryEvent(delegationId: string, content: string) {
  return { type: "session.commentary.append", event_id: eventId(), delegation_id: delegationId, content: clipCommentary(content) };
}

/** Quiet progress: the work is under way and there is nothing to say yet. */
export function thinkingEvent(delegationId: string) {
  return { type: "session.thinking.append", event_id: eventId(), delegation_id: delegationId, content: "" };
}

export function closeEvent() {
  return { type: "session.close", event_id: eventId() };
}
