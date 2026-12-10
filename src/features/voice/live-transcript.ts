/**
 * What was said on a live call, built from transcript pieces.
 *
 * GPT-Live sends no "turn finished" event, so turns are inferred: a new
 * utterance starts when the other side's pieces resume. A delegation carries
 * no task text either; the request is whatever you said since the last one
 * was taken.
 */

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export class LiveTranscript {
  private pending = "";
  private lastHeard = "";
  private lastSaid = "";
  private speaker: "user" | "assistant" | undefined;

  addHeard(delta: string): void {
    if (this.speaker !== "user") {
      this.speaker = "user";
      this.lastHeard = "";
    }
    this.lastHeard += delta;
    this.pending += delta;
  }

  addSaid(delta: string): void {
    if (this.speaker !== "assistant") {
      this.speaker = "assistant";
      this.lastSaid = "";
    }
    this.lastSaid += delta;
  }

  /** True when you have said something that no request has taken yet. */
  hasRequest(): boolean {
    return clean(this.pending) !== "";
  }

  /** What you said since the last request was taken. Empty when nothing new. */
  takeRequest(): string {
    const request = clean(this.pending);
    this.pending = "";
    return request;
  }

  /** The last thing you said. */
  heard(): string {
    return clean(this.lastHeard);
  }

  /** The last thing GPT-Live said. */
  said(): string {
    return clean(this.lastSaid);
  }
}
