import { ArrowRight, ArrowUpRight, Mic, PhoneOff, Send } from "lucide-react";
import { Link } from "react-router-dom";
import { useJarvis, useLiveCall } from "@/features/voice";
import { useSkills } from "@/lib/agentos/skills";
import { CALL_BLOCKER_TEXT, callBlocker, formatCallTime, isCallOn } from "./home-model";

/**
 * The right rail: things to ask for, and the voice.
 *
 * A quick request is a sentence handed to Jarvis, exactly as if it had been
 * said. While the voice line is open the answer is spoken; otherwise the ⌘J chat takes it.
 * Each one maps to a tool that chat really has (agenda, mail, projects and
 * tasks, invoices), so none of them promises something AgentOS can't do.
 */
const QUICK_REQUESTS = [
  { label: "Plan today", sentence: "Plan my day. What's on my agenda today, and which tasks matter most?" },
  { label: "Inbox brief", sentence: "Give me a brief of my inbox: what needs me first, then anything worth knowing." },
  { label: "What needs me?", sentence: "What needs my attention right now across my projects, tasks and mail?" },
  { label: "Overdue invoices", sentence: "Which invoices are overdue, and who should I chase first?" },
] as const;

export function HomeActions() {
  const call = useLiveCall();
  const on = isCallOn(call.phase);

  return (
    <aside className="home-rail home-actions" aria-label="Requests and voice">
      <QuickRequests spoken={on} />
      <Voice />
    </aside>
  );
}

function QuickRequests({ spoken }: { spoken: boolean }) {
  const jarvis = useJarvis();
  const skills = useSkills();
  const count = skills.data?.skills.length;

  return (
    <section className="home-block" aria-labelledby="home-requests-title">
      <div className="home-block-head">
        <h2 id="home-requests-title" className="home-label">
          Quick requests
        </h2>
      </div>
      <div className="home-requests">
        {QUICK_REQUESTS.map((request) => (
          <button key={request.label} type="button" className="home-outline os-focus-ring" onClick={() => jarvis.send(request.sentence)}>
            {request.label}
            <ArrowRight aria-hidden="true" />
          </button>
        ))}
      </div>
      <p className="home-call-note">{spoken ? "Answered aloud." : "Answered in the chat panel."}</p>
      <Link to="/connectors" className="home-skills os-focus-ring">
        Browse all skills
        <span className="home-skills-count">
          {count !== undefined ? <span aria-label={`${count} installed`}>{count}</span> : null}
          <ArrowUpRight aria-hidden="true" />
        </span>
      </Link>
    </section>
  );
}

function Voice() {
  const call = useLiveCall();
  const jarvis = useJarvis();
  const on = isCallOn(call.phase);
  const blocker = call.available ? undefined : callBlocker({ available: call.available, voice: jarvis.voice, statusError: jarvis.voiceStatusError });

  return (
    <section className="home-block" aria-labelledby="home-voice-title">
      <div className="home-block-head">
        <h2 id="home-voice-title" className="home-label">
          Voice
        </h2>
        {on ? (
          <span className="home-call-timer" role="timer" aria-label="Line open for">
            {formatCallTime(call.seconds)}
          </span>
        ) : null}
      </div>

      <p className="home-plain">
        Hold <kbd className="home-kbd">Ctrl</kbd> and speak. Let go and AgentOS answers. Jev picks the model for each request.
      </p>
      <button
        type="button"
        className="home-primary os-focus-ring"
        disabled={Boolean(blocker)}
        aria-pressed={call.holding}
        aria-describedby={blocker ? "home-call-blocker" : undefined}
        onClick={call.toggleTalk}
      >
        {call.holding ? <Send aria-hidden="true" /> : <Mic aria-hidden="true" />}
        {call.holding ? (call.phase === "connecting" ? "Connecting… keep talking" : "Tap to send") : "Tap to talk"}
      </button>
      {on && !call.holding ? (
        <button type="button" className="home-outline os-focus-ring" data-align="centre" style={{ width: "100%", marginTop: 8 }} onClick={call.stop}>
          <PhoneOff aria-hidden="true" />
          Hang up now
        </button>
      ) : null}
      <p className="home-call-note" role="status">
        {on ? "The line hangs up by itself after 90 seconds of quiet." : ""}
      </p>
      {call.error ? (
        <p className="home-call-note" data-tone="error" role="alert">
          Voice failed: {call.error}
        </p>
      ) : null}
      {blocker ? (
        <p id="home-call-blocker" className="home-call-note">
          {blocker === "no-key" ? (
            <>
              Add <code>OPENAI_API_KEY</code> to <code>.env</code> and restart AgentOS.
            </>
          ) : (
            CALL_BLOCKER_TEXT[blocker]
          )}
        </p>
      ) : null}
      {blocker === "switched-off" ? (
        <button type="button" className="home-outline os-focus-ring" data-align="centre" style={{ width: "100%", marginTop: 8 }} onClick={() => jarvis.setVoiceOn(true)}>
          Switch voice on
        </button>
      ) : null}
    </section>
  );
}
