import { ArrowRight, Check } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatCost, formatTokens } from "@/features/operations/operations-model";
import { useFocusToday } from "@/lib/agentos/focus";
import { useMail, useMissionControl, useUsageSummary } from "@/lib/agentos/queries";
import { meterSegments } from "./home-model";

/**
 * The left rail: AgentOS's own numbers, and nothing invented.
 *
 * Every figure is read from a query another screen already uses, so Home adds
 * no polling of its own. A figure that has not arrived holds its space; one
 * that could not be read says so in words rather than showing a zero.
 */

const METER_SEGMENTS = 20;

export function HomeVitals() {
  return (
    <aside className="home-rail home-vitals" aria-label="System vitals">
      <Vitals />
      <Usage />
      <TodaysThree />
    </aside>
  );
}

function BlockHead({ id, children, trailing }: { id: string; children: ReactNode; trailing?: ReactNode }) {
  return (
    <div className="home-block-head">
      <h2 id={id} className="home-label">
        {children}
      </h2>
      {trailing}
    </div>
  );
}

interface VitalState {
  loading: boolean;
  failed: boolean;
  value?: number;
}

function Vitals() {
  const mission = useMissionControl();
  const mail = useMail();

  const fromMission = (pick: number | undefined): VitalState => ({ loading: mission.isPending, failed: !mission.data && mission.isError, value: pick });
  const waiting = fromMission(mission.data?.attention.length);
  const active = fromMission(mission.data?.activeWork.length);
  const replies: VitalState = { loading: mail.isPending, failed: !mail.data && mail.isError, value: mail.data?.needsYou.length };

  return (
    <section className="home-block" aria-labelledby="home-vitals-title">
      <BlockHead id="home-vitals-title">System vitals</BlockHead>
      <ul className="home-vital-list">
        <Vital label="Waiting on you" to="/dashboard#needs-you" state={waiting} some={(count) => (count === 1 ? "decision needs you" : "decisions need you")} none="Nothing is waiting on you" />
        <Vital label="Active work" to="/dashboard#active-work" state={active} some={(count) => (count === 1 ? "agent job running" : "agent jobs running")} none="Agents are idle" />
        <Vital label="Needs reply" to="/inbox" state={replies} some={(count) => (count === 1 ? "thread in your inbox" : "threads in your inbox")} none="No mail needs you" failedText="Mail couldn't be read" />
      </ul>
    </section>
  );
}

function Vital({ label, to, state, some, none, failedText = "Couldn't be read" }: { label: string; to: string; state: VitalState; some: (count: number) => string; none: string; failedText?: string }) {
  const { loading, failed, value } = state;
  return (
    <li>
      <Link to={to} className="home-vital os-focus-ring">
        <span className="home-label">{label}</span>
        {loading ? (
          <>
            <span className="home-skeleton home-vital-number" style={{ width: 56 }} aria-hidden="true" />
            <span className="home-vital-caption">Reading…</span>
          </>
        ) : failed || value === undefined ? (
          <>
            <span className="home-vital-number" data-quiet="true" aria-hidden="true">
              –
            </span>
            <span className="home-vital-caption" data-tone="error">
              {failedText}
            </span>
          </>
        ) : (
          <>
            <span className="home-vital-number" data-quiet={value === 0}>
              {value}
            </span>
            <span className="home-vital-caption">{value === 0 ? none : some(value)}</span>
          </>
        )}
      </Link>
    </li>
  );
}

/**
 * What AI has cost this month. A share of the budget when one is set (the
 * only percentage AgentOS really has); otherwise the plain total.
 */
function Usage() {
  const { data, isPending, isError } = useUsageSummary();

  return (
    <section className="home-block" aria-labelledby="home-usage-title">
      <div className="home-card">
        <div className="home-card-top">
          <h2 id="home-usage-title" className="home-label">
            AI usage
          </h2>
          <span className="home-label">This month</span>
        </div>
        {isPending ? (
          <>
            <div className="home-card-figure">
              <span className="home-skeleton" style={{ width: 96, height: 28 }} aria-hidden="true" />
            </div>
            <p className="home-card-note">Reading usage…</p>
          </>
        ) : !data ? (
          <>
            <div className="home-card-figure">
              <span className="home-card-number" aria-hidden="true">
                –
              </span>
            </div>
            <p className="home-card-note" data-tone="error">
              {isError ? "Usage couldn't be read." : "No usage figures."}
            </p>
          </>
        ) : data.month.records === 0 ? (
          <>
            <div className="home-card-figure">
              <span className="home-card-unit">Nothing recorded this month.</span>
            </div>
            <p className="home-card-note">Runs appear here once an agent has worked.</p>
          </>
        ) : data.budget ? (
          <>
            <div className="home-card-figure">
              <span className="home-card-number">{Math.round(data.budget.fraction * 100)}%</span>
              <span className="home-card-unit">of {formatCost(data.budget.budget.monthlyUsd)} used</span>
            </div>
            <div
              className="home-meter"
              data-state={data.budget.state}
              role="meter"
              aria-label="Share of this month's AI budget used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(data.budget.fraction * 100))}
            >
              {Array.from({ length: METER_SEGMENTS }, (_, index) => (
                <span key={index} data-lit={index < meterSegments(data.budget!.fraction, METER_SEGMENTS)} />
              ))}
            </div>
            <p className="home-card-note" data-tone={data.budget.state === "ok" ? undefined : data.budget.state === "warning" ? "warning" : "error"}>
              {data.budget.state === "exceeded" ? "Over budget · " : data.budget.state === "warning" ? "Near budget · " : ""}
              {formatCost(data.budget.spentUsd)} spent
            </p>
          </>
        ) : (
          <>
            <div className="home-card-figure">
              {data.month.costUsd !== undefined ? (
                <>
                  <span className="home-card-number">{formatCost(data.month.costUsd)}</span>
                  <span className="home-card-unit">spent</span>
                </>
              ) : (
                <>
                  <span className="home-card-number">{formatTokens(data.month.tokens)}</span>
                  <span className="home-card-unit">tokens</span>
                </>
              )}
            </div>
            <p className="home-card-note">
              Today {data.today.costUsd !== undefined ? formatCost(data.today.costUsd) : "no cost reported"}
              {data.today.tokens !== undefined ? ` · ${formatTokens(data.today.tokens)} tokens` : ""}
            </p>
          </>
        )}
        <Link to="/operations" className="home-link os-focus-ring">
          Operations
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

/** Today's three from Compass, read-only. Ticking and swapping stay on the Dashboard. */
function TodaysThree() {
  const { data, isPending, isError } = useFocusToday();
  const picks = data?.day.picks ?? [];
  const done = data ? picks.filter((entry) => data.day.done.includes(entry.candidate.id)).length : 0;

  return (
    <section className="home-block" aria-labelledby="home-three-title">
      <BlockHead id="home-three-title" trailing={picks.length > 0 ? <span className="home-label">{done} of {picks.length} done</span> : undefined}>
        Today's three
      </BlockHead>
      {isPending ? (
        <ul className="home-three" aria-label="Reading today's three">
          {[72, 88, 60].map((width) => (
            <li key={width}>
              <span className="home-box" aria-hidden="true" />
              <span className="home-skeleton" style={{ width: `${width}%`, height: 14, marginTop: 4 }} aria-hidden="true" />
            </li>
          ))}
        </ul>
      ) : !data ? (
        <p className="home-plain" data-tone="error">
          {isError ? "Today's three couldn't be read." : "No plan for today."}
        </p>
      ) : picks.length === 0 ? (
        <p className="home-plain">{data.day.skipped ? "You skipped this morning's check-in." : "No plan for today yet."} Check in on the Dashboard to pick your three.</p>
      ) : (
        <ol className="home-three">
          {picks.map((entry) => {
            const isDone = data.day.done.includes(entry.candidate.id);
            return (
              <li key={entry.candidate.id}>
                <span className="home-box" data-done={isDone} aria-hidden="true">
                  {isDone ? <Check strokeWidth={2.5} /> : null}
                </span>
                {entry.candidate.href ? (
                  <Link to={entry.candidate.href} className="home-three-title os-focus-ring" data-done={isDone} title={entry.candidate.title}>
                    <span className="sr-only">{isDone ? "Done: " : "To do: "}</span>
                    {entry.candidate.title}
                  </Link>
                ) : (
                  <span className="home-three-title" data-done={isDone} title={entry.candidate.title}>
                    <span className="sr-only">{isDone ? "Done: " : "To do: "}</span>
                    {entry.candidate.title}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <div className="home-block-foot">
        <Link to="/dashboard" className="home-link os-focus-ring">
          Open Dashboard
          <ArrowRight aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
