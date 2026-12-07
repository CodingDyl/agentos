import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ModelRouteDecision } from "@shared/model-routing-types";
import { getVoiceStatus, profileLiveRequest } from "@/lib/agentos/voice";
import { useJarvis } from "./jarvis-store";
import { LiveCall } from "./live-call";
import { LiveCallContext, type LiveCallApi, type LiveCallPhase } from "./live-call-store";
import type { LiveEvent } from "./live-events";
import { inferLiveActivity } from "./live-phase";
import { LiveTranscript } from "./live-transcript";

/**
 * A hands-free GPT-Live call in front of Jarvis.
 *
 * GPT-Live only talks. When it hands a request over, what you said goes
 * through `jarvis.send` (the same ⌘J chat, page intercepts and Hermes
 * fallback, with the same confirmations), and the answer is given back for
 * GPT-Live to say. Nothing is decided here.
 */

/** How often loudness, phase and the clock are refreshed: about 15 a second. */
const TICK_MS = 66;
/** The longest request Jev's route accepts. */
const ROUTE_MAX_CHARS = 2000;

export function LiveCallProvider({ children }: { children: ReactNode }) {
  const jarvis = useJarvis();
  // Jarvis's api is rebuilt every render; callbacks here must see the current one.
  const latestJarvis = useRef(jarvis);
  useEffect(() => {
    latestJarvis.current = jarvis;
  });

  const { data: voice } = useQuery({ queryKey: ["agentos", "voice", "status"], queryFn: getVoiceStatus, staleTime: 60_000, retry: 0 });
  const available = voice?.enabled === true && voice.liveConfigured;

  const [phase, setPhase] = useState<LiveCallPhase>("off");
  const [muted, setMutedState] = useState(false);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [route, setRoute] = useState<ModelRouteDecision>();
  const [error, setError] = useState<string>();
  const [seconds, setSeconds] = useState(0);

  // The call in progress and its bookkeeping. None of it is read during render.
  const call = useRef<LiveCall | undefined>(undefined);
  const ticker = useRef<number | undefined>(undefined);
  const live = useRef({
    transcript: new LiveTranscript(),
    /** The request GPT-Live is waiting on; answers are said on its behalf. */
    delegation: undefined as string | undefined,
    working: false,
    lastHeardAt: undefined as number | undefined,
    lastSaidAt: undefined as number | undefined,
  });

  /** Ends the call and releases Jarvis. With a message, the call failed. */
  const end = useCallback((failure?: string) => {
    const active = call.current;
    if (!active) return;
    call.current = undefined;
    active.stop();
    window.clearInterval(ticker.current);
    latestJarvis.current.setLiveSink(undefined);
    live.current.delegation = undefined;
    live.current.working = false;
    setPhase(failure ? "error" : "off");
    setError(failure);
    setLevel(0);
    setSeconds(0);
  }, []);

  const start = useCallback(async () => {
    if (call.current || !available) return;

    const state = live.current;
    state.transcript = new LiveTranscript();
    state.delegation = undefined;
    state.working = false;
    state.lastHeardAt = undefined;
    state.lastSaidAt = undefined;

    const onEvent = (event: LiveEvent) => {
      if (call.current !== active) return;
      switch (event.type) {
        case "heard":
          state.transcript.addHeard(event.delta);
          state.lastHeardAt = Date.now();
          setHeard(state.transcript.heard());
          return;
        case "said":
          state.transcript.addSaid(event.delta);
          state.lastSaidAt = Date.now();
          setSaid(state.transcript.said());
          return;
        case "delegation": {
          const request = state.transcript.takeRequest();
          if (!request) {
            // Nothing new was said: there is no request to hand over.
            active.thinking(event.id);
            return;
          }
          // A newer request replaces the one still out.
          state.delegation = event.id;
          state.working = true;
          setRoute(undefined);
          // Shown on Home; the hand-off does not wait for it.
          profileLiveRequest(request.slice(0, ROUTE_MAX_CHARS)).then(
            (decision) => {
              if (call.current === active && state.delegation === event.id) setRoute(decision);
            },
            () => undefined,
          );
          latestJarvis.current.send(request);
          return;
        }
        case "error":
          // The call is still up; a dropped connection arrives separately.
          setError(event.message);
          return;
        case "closed":
          end(event.reason ? `GPT-Live ended the call (${event.reason}).` : "GPT-Live ended the call.");
          return;
        default:
          return;
      }
    };

    const active = new LiveCall({ onEvent, onDropped: (message) => end(message) });
    call.current = active;
    active.setMuted(false);
    setMutedState(false);
    setError(undefined);
    setHeard("");
    setSaid("");
    setRoute(undefined);
    setPhase("connecting");

    // Fish and the recorder give way: one voice at a time.
    latestJarvis.current.cancelTranscript();
    latestJarvis.current.setLiveSink((text) => {
      const delegation = state.delegation;
      if (call.current !== active || !delegation) return;
      state.working = false;
      active.speak(delegation, text);
    });

    try {
      await active.start();
    } catch (failure) {
      // Stopped while connecting: `end` has already tidied up.
      if (call.current === active) end(failure instanceof Error ? failure.message : "The live call could not start.");
      return;
    }
    if (call.current !== active) return;

    const startedAt = Date.now();
    setPhase("idle");
    ticker.current = window.setInterval(() => {
      const now = Date.now();
      const { mic, remote } = active.levels();
      const activity = inferLiveActivity({
        now,
        micLevel: mic,
        remoteLevel: remote,
        lastHeardAt: state.lastHeardAt,
        lastSaidAt: state.lastSaidAt,
        working: state.working,
      });
      setPhase(activity);
      // Two decimals: equal values are skipped by React, so silence costs no renders.
      setLevel(Math.round((activity === "speaking" ? remote : mic) * 100) / 100);
      setSeconds(Math.floor((now - startedAt) / 1000));
    }, TICK_MS);
  }, [available, end]);

  const stop = useCallback(() => {
    if (call.current) end();
    else {
      // Nothing is on: this dismisses a failed call's message.
      setPhase("off");
      setError(undefined);
    }
  }, [end]);

  const setMuted = useCallback((on: boolean) => {
    call.current?.setMuted(on);
    setMutedState(on);
  }, []);

  // Leaving the app (or losing the provider) hangs up.
  useEffect(() => () => end(), [end]);

  const api = useMemo<LiveCallApi>(
    () => ({ available, phase, start, stop, muted, setMuted, level, heard, said, route, error, seconds }),
    [available, phase, start, stop, muted, setMuted, level, heard, said, route, error, seconds],
  );

  return <LiveCallContext.Provider value={api}>{children}</LiveCallContext.Provider>;
}
