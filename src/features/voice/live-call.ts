import { startLiveSession } from "@/lib/agentos/voice";
import { closeEvent, commentaryEvent, parseLiveEvent, thinkingEvent, type LiveEvent } from "./live-events";
import { describeMicFailure, micSupportFailure, readMicPermission } from "./mic-permission";

/**
 * One GPT-Live call over WebRTC. Not React: the provider owns one of these
 * per call and throws it away afterwards.
 *
 * The microphone goes up as a media track and GPT-Live's voice comes back as
 * one; the data channel carries only JSON events. The OpenAI key never
 * exists here: the server turns our offer into OpenAI's answer.
 */

const ICE_TIMEOUT_MS = 4_000;
const STARTED_TIMEOUT_MS = 15_000;
const CLOSE_TIMEOUT_MS = 1_000;

export interface LiveCallHandlers {
  /** Every event after the call has started, except `started` itself. */
  onEvent: (event: LiveEvent) => void;
  /** The call broke after it had started. It is already cleaned up. */
  onDropped: (message: string) => void;
}

/** Reads loudness 0..1 from a stream, as the recorder's meter does. */
function createMeter(context: AudioContext, media: MediaStream): () => number {
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(media).connect(analyser);
  const samples = new Uint8Array(analyser.fftSize);
  return () => {
    analyser.getByteTimeDomainData(samples);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128) / 128);
    return Math.min(1, peak * 2);
  };
}

function iceGathered(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    // Whatever candidates exist after the wait are sent; a slow network
    // interface must not hold the call up.
    const timer = setTimeout(resolve, ICE_TIMEOUT_MS);
    peer.addEventListener("icegatheringstatechange", () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}

export class LiveCall {
  private mic: MediaStream | undefined;
  private peer: RTCPeerConnection | undefined;
  private channel: RTCDataChannel | undefined;
  private audio: HTMLAudioElement | undefined;
  private context: AudioContext | undefined;
  private micMeter: (() => number) | undefined;
  private remoteMeter: (() => number) | undefined;
  private muted = false;
  /** stop() was called, or the call failed: nothing more is reported. */
  private ended = false;
  private live = false;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  private onStarted: (() => void) | undefined;
  private onStartFailed: ((failure: Error) => void) | undefined;

  constructor(private readonly handlers: LiveCallHandlers) {}

  /** Resolves once GPT-Live says the session has started. Rejects with a message worth showing. */
  async start(): Promise<void> {
    try {
      await this.connect();
      this.live = true;
    } catch (failure) {
      this.ended = true;
      this.cleanup();
      throw failure instanceof Error ? failure : new Error("The live call could not start.");
    }
  }

  private async connect(): Promise<void> {
    const unsupported = micSupportFailure();
    if (unsupported) throw new Error(unsupported.message);
    if (typeof RTCPeerConnection === "undefined") throw new Error("This browser cannot make live calls.");

    let mic: MediaStream;
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (failure) {
      const problem = describeMicFailure(failure, await readMicPermission());
      throw new Error(problem.detail ? `${problem.message} (${problem.detail})` : problem.message, { cause: failure });
    }
    this.mic = mic;
    this.assertOpen();
    this.setMuted(this.muted);

    // Loudness is a nicety for the orb. Without it the call still works.
    try {
      this.context = new AudioContext();
      void this.context.resume().catch(() => undefined);
      this.micMeter = createMeter(this.context, mic);
    } catch {
      this.micMeter = undefined;
    }

    const peer = new RTCPeerConnection();
    this.peer = peer;
    for (const track of mic.getTracks()) peer.addTrack(track, mic);

    peer.ontrack = (event) => {
      const remote = event.streams[0] ?? new MediaStream([event.track]);
      // Chrome only feeds a remote stream to an analyser while an element plays it.
      const audio = this.audio ?? new Audio();
      this.audio = audio;
      audio.autoplay = true;
      audio.srcObject = remote;
      void audio.play().catch(() => undefined);
      try {
        if (this.context) this.remoteMeter = createMeter(this.context, remote);
      } catch {
        this.remoteMeter = undefined;
      }
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed" || peer.connectionState === "closed") this.fail("The live call lost its connection.");
    };

    // The events channel must exist before the offer is made.
    const channel = peer.createDataChannel("oai-events");
    this.channel = channel;
    channel.onmessage = (message) => this.receive(message.data);

    const started = new Promise<void>((resolve, reject) => {
      this.onStarted = resolve;
      this.onStartFailed = reject;
    });
    // A failure before anyone awaits `started` must not be an unhandled rejection.
    started.catch(() => undefined);

    await peer.setLocalDescription(await peer.createOffer());
    await iceGathered(peer);
    this.assertOpen();

    const answer = await startLiveSession(peer.localDescription?.sdp ?? "");
    this.assertOpen();
    await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp });

    const timer = setTimeout(() => this.onStartFailed?.(new Error("GPT-Live did not answer. Try the call again.")), STARTED_TIMEOUT_MS);
    try {
      await started;
    } finally {
      clearTimeout(timer);
    }
    this.assertOpen();
  }

  /** stop() during start-up: abandon it quietly; stop has already cleaned up. */
  private assertOpen(): void {
    if (this.ended) throw new Error("The call was ended.");
  }

  private receive(data: unknown): void {
    if (typeof data !== "string") return;
    const event = parseLiveEvent(data);
    if (!event) return;

    if (event.type === "closed") {
      const asked = this.ended;
      this.ended = true;
      this.cleanup();
      if (asked) return;
      if (this.live) this.handlers.onEvent(event);
      else this.onStartFailed?.(new Error(event.reason ? `GPT-Live closed the call (${event.reason}).` : "GPT-Live closed the call."));
      return;
    }
    if (this.ended) return;
    if (event.type === "started") {
      this.onStarted?.();
      return;
    }
    // An error before the session starts is why it will not start.
    if (event.type === "error" && !this.live) {
      this.onStartFailed?.(new Error(event.message));
      return;
    }
    this.handlers.onEvent(event);
  }

  private fail(message: string): void {
    if (this.ended) return;
    this.ended = true;
    const wasLive = this.live;
    this.cleanup();
    if (wasLive) this.handlers.onDropped(message);
    else this.onStartFailed?.(new Error(message));
  }

  private sendEvent(event: object): boolean {
    if (this.channel?.readyState !== "open") return false;
    try {
      this.channel.send(JSON.stringify(event));
      return true;
    } catch {
      return false;
    }
  }

  /** Gives GPT-Live the backend's answer to say. False if the call is not open. */
  speak(delegationId: string, text: string): boolean {
    if (this.ended || !text.trim()) return false;
    return this.sendEvent(commentaryEvent(delegationId, text));
  }

  thinking(delegationId: string): void {
    if (!this.ended) this.sendEvent(thinkingEvent(delegationId));
  }

  setMuted(on: boolean): void {
    this.muted = on;
    for (const track of this.mic?.getAudioTracks() ?? []) track.enabled = !on;
  }

  /** Loudness 0..1 of the microphone (0 while muted) and of GPT-Live. */
  levels(): { mic: number; remote: number } {
    return { mic: this.muted ? 0 : (this.micMeter?.() ?? 0), remote: this.remoteMeter?.() ?? 0 };
  }

  /**
   * Ends the call. The microphone and the voice stop at once; the connection
   * stays up briefly so GPT-Live can acknowledge the close.
   */
  stop(): void {
    if (this.ended) return;
    this.ended = true;
    this.onStartFailed?.(new Error("The call was ended."));
    this.releaseMedia();
    if (this.sendEvent(closeEvent())) this.closeTimer = setTimeout(() => this.cleanup(), CLOSE_TIMEOUT_MS);
    else this.cleanup();
  }

  private releaseMedia(): void {
    for (const track of this.mic?.getTracks() ?? []) track.stop();
    this.mic = undefined;
    if (this.audio) {
      this.audio.pause();
      this.audio.srcObject = null;
      this.audio = undefined;
    }
    this.micMeter = undefined;
    this.remoteMeter = undefined;
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
  }

  private cleanup(): void {
    clearTimeout(this.closeTimer);
    this.releaseMedia();
    if (this.channel) {
      this.channel.onmessage = null;
      this.channel.close();
      this.channel = undefined;
    }
    if (this.peer) {
      this.peer.ontrack = null;
      this.peer.onconnectionstatechange = null;
      for (const receiver of this.peer.getReceivers()) receiver.track.stop();
      this.peer.close();
      this.peer = undefined;
    }
  }
}
