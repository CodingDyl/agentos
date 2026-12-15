import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { AgentJobSummary, AgentLesson } from "@shared/agent-types";
import { AppShell, PageLoader } from "@/components/os";
import { PAPER_FOCUS, PAPER_INPUT, PaperButton, PaperCard, PaperSection, PaperStage, Tag } from "@/components/paper";
import { useNavigationItems } from "@/config/use-navigation";
import { useAgent, useDeleteAgentLesson, usePatchAgent, useUpdateAgentLesson } from "@/lib/agentos/queries";
import { cn } from "@/lib/utils";
import { AgentForm } from "./agent-form";
import { splitLessons } from "./agents-model";

export function AgentProfilePage() {
  const navigationItems = useNavigationItems();
  const { id = "" } = useParams();
  const { data, isPending, isFetching, error, refetch } = useAgent(id);
  const save = usePatchAgent(id);

  return (
    <AppShell navigationItems={navigationItems} pageId="agent-profile" activeHref="/operations">
      <PaperStage>
        {isPending ? (
          <PageLoader variant="page" />
        ) : !data ? (
          <div className="py-4">
            <h1 className="text-[16px] font-semibold tracking-[-0.02em]">That agent has no record.</h1>
            <p className="mt-2 max-w-[60ch] text-[14px] leading-6 text-paper-char">{error?.message ?? "Nothing was returned for this agent."}</p>
            <PaperButton variant="amber" className="mt-5" disabled={isFetching} onClick={() => void refetch()}>
              {isFetching ? "Trying again…" : "Try again"}
            </PaperButton>
          </div>
        ) : (
          <div>
            <Link
              to="/operations?tab=specialists"
              className={cn("-mx-1 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-[13px] text-paper-sage transition-colors duration-150 hover:text-paper-moss", PAPER_FOCUS)}
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Specialists
            </Link>

            <header className="mt-3 flex flex-wrap items-end justify-between gap-4 border-b border-paper-mist pb-6">
              <div className="min-w-0">
                <h1 className="text-[28px] leading-9 font-semibold tracking-[-0.015em] text-paper-moss">
                  <span className="mr-2" aria-hidden="true">
                    {data.agent.avatar}
                  </span>
                  {data.agent.name}
                </h1>
                <p className="mt-2 text-[14px] text-paper-sage">{data.agent.role}</p>
                <p className="mt-2 max-w-[72ch] text-[14px] leading-6 text-paper-char">{data.agent.mission}</p>
              </div>
            </header>

            <div className="mt-8 grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)]">
              <div className="min-w-0 space-y-10">
                <PaperSection label="Jobs" count={data.jobs.length}>
                  {data.jobs.length === 0 ? (
                    <p className="text-[14px] leading-6 text-paper-sage">No jobs on this agent yet.</p>
                  ) : (
                    <ul className="divide-y divide-paper-stone rounded-md border border-paper-mist">
                      {data.jobs.map((job) => (
                        <li key={job.id}>
                          <JobLine job={job} />
                        </li>
                      ))}
                    </ul>
                  )}
                </PaperSection>

                {data.agent.memoryNotes ? (
                  <PaperCard>
                    <h2 className="text-[13px] font-medium text-paper-char">Memory</h2>
                    <p className="mt-2 whitespace-pre-wrap text-[14px] leading-6 text-paper-moss">{data.agent.memoryNotes}</p>
                  </PaperCard>
                ) : null}

                <LessonsSection agentId={data.agent.id} lessons={data.agent.lessons} />
              </div>

              <div className="min-w-0">
                <PaperSection label="Edit">
                  <AgentForm
                    key={`${data.agent.id}:${data.agent.updatedAt}`}
                    agent={data.agent}
                    pending={save.isPending}
                    error={save.error?.message}
                    onSave={(patch) => save.mutate(patch)}
                  />
                </PaperSection>
              </div>
            </div>
          </div>
        )}
      </PaperStage>
    </AppShell>
  );
}

function LessonsSection({ agentId, lessons }: { agentId: string; lessons: readonly AgentLesson[] }) {
  const update = useUpdateAgentLesson(agentId);
  const remove = useDeleteAgentLesson(agentId);
  const { proposed, active } = splitLessons(lessons);
  const failure = update.error ?? remove.error;
  const busy = update.isPending || remove.isPending;

  return (
    <PaperSection label="Lessons" count={lessons.length}>
      {lessons.length === 0 ? (
        <p className="text-[14px] leading-6 text-paper-sage">
          No lessons yet. They come from the reasons you give when you send work back or reject it.
        </p>
      ) : (
        <div className="space-y-6">
          {proposed.length > 0 ? (
            <div>
              <h3 className="text-[13px] font-medium text-paper-char">Waiting for your OK</h3>
              <ul className="mt-2 divide-y divide-paper-stone rounded-md border border-paper-mist">
                {proposed.map((lesson) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    busy={busy}
                    onSave={(text, done) => update.mutate({ lessonId: lesson.id, patch: { text, status: "active" } }, { onSuccess: done })}
                    onKeep={() => update.mutate({ lessonId: lesson.id, patch: { status: "active" } })}
                    onRemove={() => remove.mutate(lesson.id)}
                  />
                ))}
              </ul>
            </div>
          ) : null}

          {active.length > 0 ? (
            <div>
              {proposed.length > 0 ? <h3 className="text-[13px] font-medium text-paper-char">Active</h3> : null}
              <ul className={cn("divide-y divide-paper-stone rounded-md border border-paper-mist", proposed.length > 0 && "mt-2")}>
                {active.map((lesson) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    busy={busy}
                    onSave={(text, done) => update.mutate({ lessonId: lesson.id, patch: { text } }, { onSuccess: done })}
                    onRemove={() => remove.mutate(lesson.id)}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {failure ? (
        <p role="alert" className="mt-3 text-[13px] leading-5 text-paper-flame">
          {failure.message}
        </p>
      ) : null}
    </PaperSection>
  );
}

function LessonRow({
  lesson,
  busy,
  onSave,
  onKeep,
  onRemove,
}: {
  lesson: AgentLesson;
  busy: boolean;
  /** Saves the edited text; `done` closes the editor once it has gone through. */
  onSave: (text: string, done: () => void) => void;
  /** Present only for a proposed lesson: approve it as written. */
  onKeep?: () => void;
  onRemove: () => void;
}) {
  const proposed = lesson.status === "proposed";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(lesson.text);
  const id = `lesson-${lesson.id}`;
  const valid = text.trim().length >= 10 && text.trim().length <= 600;
  const date = new Date(lesson.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  return (
    <li className="px-4 py-3">
      {editing ? (
        <div>
          <label htmlFor={id} className="sr-only">
            Lesson text
          </label>
          <textarea
            id={id}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            maxLength={600}
            className={cn(PAPER_INPUT, "w-full resize-y py-2", PAPER_FOCUS)}
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <PaperButton
              variant="amber"
              disabled={busy || !valid}
              onClick={() => onSave(text.trim(), () => setEditing(false))}
            >
              {proposed ? "Save and keep" : "Save"}
            </PaperButton>
            <PaperButton
              disabled={busy}
              onClick={() => {
                setText(lesson.text);
                setEditing(false);
              }}
            >
              Cancel
            </PaperButton>
          </div>
        </div>
      ) : (
        <>
          <p className="whitespace-pre-wrap text-[14px] leading-6 text-paper-moss">{lesson.text}</p>
          <p className="mt-1 text-[13px] text-paper-sage">
            {date}
            {lesson.sourceJobId ? (
              <>
                {" · "}
                <Link to={`/workers/jobs/${lesson.sourceJobId}`} className={cn("underline underline-offset-2 hover:text-paper-moss", PAPER_FOCUS)}>
                  Source job
                </Link>
              </>
            ) : null}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {proposed && onKeep ? (
              <PaperButton variant="amber" disabled={busy} onClick={onKeep}>
                Keep
              </PaperButton>
            ) : null}
            <PaperButton
              disabled={busy}
              onClick={() => {
                setText(lesson.text);
                setEditing(true);
              }}
            >
              Edit
            </PaperButton>
            <PaperButton variant="danger" disabled={busy} onClick={onRemove}>
              {proposed ? "Dismiss" : "Delete"}
            </PaperButton>
          </div>
        </>
      )}
    </li>
  );
}

function JobLine({ job }: { job: AgentJobSummary }) {
  return (
    <Link to={job.href} className={cn("flex items-start justify-between gap-4 px-4 py-3 hover:bg-paper-cream", PAPER_FOCUS)}>
      <span className="min-w-0">
        <span className="block truncate text-[14px] text-paper-moss">{job.objective}</span>
        <span className="mt-0.5 block text-[13px] text-paper-sage">
          {job.worker.toUpperCase()} · {job.project}
        </span>
      </span>
      <Tag tone={job.status === "failed" ? "flame" : job.status === "completed" ? "green" : "muted"}>{job.status.replace(/_/g, " ")}</Tag>
    </Link>
  );
}
