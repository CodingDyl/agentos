/**
 * When a request GPT-Live hands over is ready to send.
 *
 * `session.delegation.created` carries no task text, and OpenAI's docs say it
 * "may arrive before the full sentence is transcribed". So the request is not
 * taken the moment the notice arrives: it waits until you have let go of the
 * key and your words have stopped arriving. A notice that never gets words is
 * answered as empty, so GPT-Live is never left waiting on nothing.
 */

/** Words count as finished once none have arrived for this long. */
export const HEARD_SETTLE_MS = 700;
/** The longest wait, after the key is up, for words to arrive or settle. */
export const MAX_SETTLE_WAIT_MS = 4_000;
/** The longest wait on a held key, in case its release was missed. */
export const MAX_HOLD_WAIT_MS = 60_000;

export interface DelegationSignals {
  now: number;
  /** When the notice arrived. */
  receivedAt: number;
  /** The talk key is held: you may still be speaking. */
  holding: boolean;
  /** When the last piece of what you said arrived; undefined if none yet. */
  lastHeardAt: number | undefined;
  /** Something you said has not been sent yet. */
  hasWords: boolean;
}

export type DelegationStep = "wait" | "send" | "empty";

export function delegationStep({ now, receivedAt, holding, lastHeardAt, hasWords }: DelegationSignals): DelegationStep {
  const waited = now - receivedAt;
  const done = hasWords ? "send" : "empty";
  if (holding) return waited >= MAX_HOLD_WAIT_MS ? done : "wait";
  if (waited >= MAX_SETTLE_WAIT_MS) return done;
  if (!hasWords) return "wait";
  return lastHeardAt !== undefined && now - lastHeardAt < HEARD_SETTLE_MS ? "wait" : "send";
}
