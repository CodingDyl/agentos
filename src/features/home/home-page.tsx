import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/os";
import { useNavigationItems } from "@/config/use-navigation";
import { greeting } from "@/features/mission-control/mission-control-model";
import { useJarvis, useLiveCall } from "@/features/voice";
import { useMissionControl } from "@/lib/agentos/queries";
import { HomeActions } from "./home-actions";
import { PHASE_CHIPS, clockParts, currentChip, formatCallTime, isCallOn, orbWord, phaseSentence, routeLine } from "./home-model";
import { HomeOrb } from "./home-orb";
import { HomeVitals } from "./home-vitals";
import "./home.css";

/**
 * Home: the front door.
 *
 * The orb first, the live call second, the rails quiet. It is the one screen
 * outside Quiet Terminal's "no glow, no capitals" rule (DESIGN.md, "Home
 * exception"); contrast, focus, reduced motion and "never colour alone" all
 * still hold. Every number on it is read from AgentOS; nothing is invented.
 */
export function HomePage() {
  const navigationItems = useNavigationItems();
  const { data } = useMissionControl();
  const running = (data?.activeWork.length ?? 0) > 0;

  return (
    <AppShell navigationItems={navigationItems} pageId="home" activeHref="/" agentState={running ? "running" : "idle"} agentLabel={running ? "Agents running" : "Agents idle"}>
      <div className="home">
        <header className="home-top">
          <div>
            <h1 className="home-wordmark">
              AgentOS <span className="home-wordmark-place">/ Home</span>
            </h1>
            <p className="home-label home-greeting">{greeting("Dylan")}</p>
          </div>
          <HomeClock />
        </header>

        <div className="home-grid">
          <HomeVitals />
          <HomeCentre />
          <HomeActions />
        </div>
      </div>
    </AppShell>
  );
}

/** Ticks once a second, on its own, so nothing else on the page re-renders with it. */
function HomeClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const { hours, minutes, seconds } = clockParts(now);
  const date = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(now);

  return (
    <div className="home-clock">
      <time className="home-clock-time" dateTime={now.toISOString()}>
        {hours}:{minutes}
        <span className="home-clock-seconds">:{seconds}</span>
      </time>
      <p className="home-label home-clock-date">{date}</p>
    </div>
  );
}

function HomeCentre() {
  const call = useLiveCall();
  const jarvis = useJarvis();
  const [paused, setPaused] = useState(false);
  const on = isCallOn(call.phase);
  const current = currentChip(call.phase);
  const voiceOn = jarvis.voice?.enabled;
  const liveReady = jarvis.voice?.liveConfigured;

  return (
    <section className="home-centre" aria-label="Voice activity">
      <ul className="home-states" aria-label="Voice status">
        <li className="home-state home-label">
          <span className="home-dot" data-on={voiceOn === true} aria-hidden="true" />
          Voice
          <span className="home-state-value">{voiceOn === undefined ? "checking" : voiceOn ? "on" : "off"}</span>
        </li>
        <li className="home-state home-label">
          <span className="home-dot" data-on={liveReady === true} aria-hidden="true" />
          GPT-Live
          <span className="home-state-value">{liveReady === undefined ? "checking" : liveReady ? "ready" : "no key"}</span>
        </li>
        {on ? (
          <li className="home-state home-label">
            <span className="home-dot" data-on="true" aria-hidden="true" />
            Line
            <span className="home-state-value">{formatCallTime(call.seconds)}</span>
          </li>
        ) : null}
      </ul>

      <div className="home-stage">
        <HomeOrb className="home-orb" phase={call.phase} level={call.level} paused={paused} />
        {/* The same state is said in the status line below, so this is for the eye only. */}
        <div className="home-word" aria-hidden="true">
          <span className="home-word-big">{orbWord(call.phase, call.route)}</span>
          <span className="home-label home-word-caption">{call.phase === "working" && call.route ? "Routed model · working" : on ? "Voice line open" : "AgentOS voice"}</span>
        </div>
      </div>

      <ul className="home-chips" aria-label="Voice state">
        {PHASE_CHIPS.map((chip) => {
          const isCurrent = chip.phase === current;
          return (
            <li key={chip.phase} className="home-chip" aria-current={isCurrent ? "true" : undefined}>
              {isCurrent ? <span className="home-chip-mark" aria-hidden="true" /> : null}
              {chip.label}
              {isCurrent ? <span className="sr-only"> (now)</span> : null}
            </li>
          );
        })}
      </ul>

      <div className="home-status">
        <p className="home-status-text" role="status" data-tone={call.phase === "error" ? "error" : undefined}>
          {phaseSentence(call.phase, call.error)}
        </p>
        <button type="button" className="home-quiet-button os-focus-ring" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>
          {paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          {paused ? "Resume motion" : "Pause motion"}
        </button>
      </div>

      <dl className="home-said">
        <div className="home-said-row">
          <dt className="home-label">You</dt>
          <dd data-empty={!call.heard} title={call.heard || undefined}>
            {call.heard || "Nothing heard yet"}
          </dd>
        </div>
        <div className="home-said-row">
          <dt className="home-label">AgentOS</dt>
          <dd data-empty={!call.said} title={call.said || undefined} aria-live="polite">
            {call.said || "Nothing said yet"}
          </dd>
        </div>
        <div className="home-said-row">
          <dt className="home-label">Route</dt>
          <dd className="home-route" data-empty={!call.route} title={call.route?.reason}>
            {call.route ? routeLine(call.route) : "No request routed yet"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
