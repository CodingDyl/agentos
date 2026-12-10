import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ModelRouteDecision } from "@shared/model-routing-types";
import { getVoiceStatus, profileLiveRequest } from "@/lib/agentos/voice";
import { useJarvis } from "./jarvis-store";
import { LiveCall } from "./live-call";
import { LiveCallContext, type LiveCallApi, type LiveCallPhase } from "./live-call-store";
import type { LiveEvent } from "./live-events";
import { delegationStep } from "./live-delegation";
import { inferLiveActivity, shouldHangUp } from "./live-phase";
import { LiveTranscript } from "./live-transcript";
import { PushToTalk } from "./push-to-talk";

/**
 * GPT-Live as Jarvis's voice, hold to talk.
 *
 * Hold Control and speak; let go and GPT-Live answers. The microphone is open
 * to GPT-Live only while you hold the key. The line opens on the first press,
 * stays up between turns so the next one is instant, and hangs itself up after
 * `IDLE_HANG_UP_MS` of quiet.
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
/** How often a handed-over request checks whether your words have settled. */
const SETTLE_POLL_MS = 150;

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
  const [holding, setHolding] = useState(false);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [route, setRoute] = useState<ModelRouteDecision>();
  const [error, setError] = useState<string>();
  const [seconds, setSeconds] = useState(0);

  // The call in progress and its bookkeeping. None of it is read during render.
  const call = useRef<LiveCall | undefined>(undefined);
  const ticker = useRef<number | undefined>(undefined);
  /** The wait for a handed-over request's words to settle. */
  const settling = useRef<number | undefined>(undefined);
  /** Read by callbacks that outlive a render: is the key held right now? */
  const holdingNow = useRef(false);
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
    window.clearTimeout(settling.current);
    latestJarvis.current.setLiveSink(undefined);
    live.current.delegation = undefined;
    live.current.working = false;
    holdingNow.current = false;
    setHolding(false);
    setPhase(failure ? "error" : "off");
    setError(failure);
    setLevel(0);
    setSeconds(0);
  }, []);

  const connect = useCallback(async () => {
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
          // Answers are said on behalf of the newest request, whatever it was.
          state.delegation = event.id;
          const receivedAt = Date.now();
          // The notice can come before your words do: wait for them to settle.
          const dispatch = () => {
            if (call.current !== active || state.delegation !== event.id) return;
            const step = delegationStep({
              now: Date.now(),
              receivedAt,
              holding: holdingNow.current,
              lastHeardAt: state.lastHeardAt,
              hasWords: state.transcript.hasRequest(),
            });
            if (step === "wait") {
              settling.current = window.setTimeout(dispatch, SETTLE_POLL_MS);
              return;
            }
            if (step === "empty") {
              // Work already out answers under this request when it finishes.
              if (state.working) active.thinking(event.id);
              // Never leave GPT-Live waiting on a request that was not heard.
              else active.speak(event.id, "I did not catch a request. Ask the owner to say it again.");
              return;
            }
            const request = state.transcript.takeRequest();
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
          };
          window.clearTimeout(settling.current);
          dispatch();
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
    // The microphone is open only while the key is held, from the first frame.
    active.setMuted(!holdingNow.current);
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
    let lastActiveAt = startedAt;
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
      if (holdingNow.current || activity !== "idle") lastActiveAt = now;
      if (shouldHangUp({ now, lastActiveAt, activity, holding: holdingNow.current })) {
        end();
        return;
      }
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

  const beginTalk = useCallback(() => {
    if (!available || holdingNow.current) return;
    holdingNow.current = true;
    setHolding(true);
    if (call.current) call.current.setMuted(false);
    else void connect();
  }, [available, connect]);

  const endTalk = useCallback(() => {
    if (!holdingNow.current) return;
    holdingNow.current = false;
    setHolding(false);
    call.current?.setMuted(true);
  }, []);

  const toggleTalk = useCallback(() => (holdingNow.current ? endTalk() : beginTalk()), [beginTalk, endTalk]);

  // Hold Control to talk. The rules (held alone, not a shortcut, focus lost)
  // are the same ones Jarvis used with Fish; see push-to-talk.ts.
  const talk = useRef({ beginTalk, endTalk });
  useEffect(() => {
    talk.current = { beginTalk, endTalk };
  }, [beginTalk, endTalk]);

  useEffect(() => {
    if (!available) return;
    const ptt = new PushToTalk({
      start: () => talk.current.beginTalk(),
      // GPT-Live decides whether what it heard was speech; a slip is just a short silence.
      finish: () => talk.current.endTalk(),
      cancel: () => talk.current.endTalk(),
    });
    const down = (event: KeyboardEvent) => ptt.keyDown(event);
    const up = (event: KeyboardEvent) => ptt.keyUp(event);
    const blur = () => ptt.blur();
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
      ptt.blur();
    };
  }, [available]);

  // Leaving the app (or losing the provider) hangs up.
  useEffect(() => () => end(), [end]);

  const api = useMemo<LiveCallApi>(
    () => ({ available, phase, holding, beginTalk, endTalk, toggleTalk, stop, level, heard, said, route, error, seconds }),
    [available, phase, holding, beginTalk, endTalk, toggleTalk, stop, level, heard, said, route, error, seconds],
  );

  return <LiveCallContext.Provider value={api}>{children}</LiveCallContext.Provider>;
}
