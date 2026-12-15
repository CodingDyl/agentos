import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AgentLessonPatchSchema,
  LESSON_TEXT_MAX,
  LESSON_TEXT_MIN,
  type AgentJobSummary,
  type AgentLesson,
  type AgentLessonPatch,
  type AgentReviewedJob,
  type AgentTrust,
} from "@shared/agent-types";
import { AppShell, PageLoader } from "@/components/os";
import { PAPER_FOCUS, PAPER_INPUT, PaperButton, PaperCard, PaperSection, PaperStage, Tag } from "@/components/paper";
import { useNavigationItems } from "@/config/use-navigation";
import { useAgent, useDeleteAgentLesson, usePatchAgent, useUpdateAgentLesson } from "@/lib/agentos/queries";
import { cn } from "@/lib/utils";
import { AgentForm } from "./agent-form";
import { firstTimePercent, splitLessons, trustLabel } from "./agents-model";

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
                <p className="mt-2 max-w-[72ch] text-[13px] leading-5 text-paper-sage">{trustLabel(data.trust)}</p>
              </div>
            </header>

            <div className="mt-8 grid gap-x-12 gap-y-10 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)]">
              <div className="min-w-0 space-y-10">
                <PaperSection label="First-time approval">
                  <FirstTimeApproval trust={data.trust} reviewed={data.reviewed} />
                </PaperSection>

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
  // One error at a time: starting any action clears what the last one left.
  const clearErrors = () => {
    update.reset();
    remove.reset();
  };
  // The lesson the last action was for, so a failure shows in its own row.
  const [actedOn, setActedOn] = useState<string | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  // A row that is removed or moves lists takes its focused button with it;
  // focus lands on the section instead of falling to the document.
  const focusSection = () => sectionRef.current?.focus();
  const save = (lessonId: string, patch: AgentLessonPatch, done?: () => void, moves = false) => {
    clearErrors();
    setActedOn(lessonId);
    update.mutate(
      { lessonId, patch },
      {
        onSuccess: () => {
          done?.();
          if (moves) focusSection();
        },
      },
    );
  };
  const drop = (lessonId: string) => {
    clearErrors();
    setActedOn(lessonId);
    remove.mutate(lessonId, { onSuccess: focusSection });
  };

  return (
    <PaperSection label="Lessons" count={lessons.length}>
      <div ref={sectionRef} tabIndex={-1} className="outline-none">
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
                    error={actedOn === lesson.id ? failure?.message : undefined}
                    onClearError={clearErrors}
                    onSave={(text, done) => save(lesson.id, { text, status: "active" }, done, true)}
                    onKeep={() => save(lesson.id, { status: "active" }, undefined, true)}
                    onRemove={() => drop(lesson.id)}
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
                    error={actedOn === lesson.id ? failure?.message : undefined}
                    onClearError={clearErrors}
                    onSave={(text, done) => save(lesson.id, { text }, done)}
                    onRemove={() => drop(lesson.id)}
                  />
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      </div>
    </PaperSection>
  );
}

function LessonRow({
  lesson,
  busy,
  error,
  onClearError,
  onSave,
  onKeep,
  onRemove,
}: {
  lesson: AgentLesson;
  busy: boolean;
  /** Why the last action on this lesson failed. */
  error?: string;
  onClearError: () => void;
  /** Saves the edited text; `done` closes the editor once it has gone through. */
  onSave: (text: string, done: () => void) => void;
  /** Present only for a proposed lesson: approve it as written. */
  onKeep?: () => void;
  onRemove: () => void;
}) {
  const proposed = lesson.status === "proposed";
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(lesson.text);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const wasEditing = useRef(false);
  const id = `lesson-${lesson.id}`;
  const valid = AgentLessonPatchSchema.safeParse({ text }).success;
  const excerpt = lesson.text.length > 40 ? `${lesson.text.slice(0, 40).trimEnd()}…` : lesson.text;

  // Focus follows the editor: into the textarea when it opens, back to this
  // row's Edit button when it closes.
  useEffect(() => {
    if (editing) {
      editorRef.current?.focus();
    } else if (wasEditing.current) {
      rowRef.current?.querySelector<HTMLButtonElement>("[data-lesson-edit]")?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);
  // The delete confirmation takes focus when it opens, and gives it back on Cancel.
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (confirmingDelete) {
      rowRef.current?.querySelector<HTMLButtonElement>("[data-lesson-confirm]")?.focus();
    } else if (wasConfirming.current) {
      rowRef.current?.querySelector<HTMLButtonElement>("[data-lesson-delete]")?.focus();
    }
    wasConfirming.current = confirmingDelete;
  }, [confirmingDelete]);
  const parsed = new Date(lesson.createdAt);
  const date = Number.isNaN(parsed.getTime())
    ? null
    : parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  return (
    <li ref={rowRef} className="px-4 py-3">
      {editing ? (
        <div>
          <label htmlFor={id} className="sr-only">
            Lesson text
          </label>
          <textarea
            ref={editorRef}
            id={id}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            readOnly={busy}
            aria-invalid={!valid}
            aria-describedby={`${id}-hint`}
            className={cn(PAPER_INPUT, "w-full resize-y py-2", PAPER_FOCUS)}
          />
          <p id={`${id}-hint`} className={cn("mt-1 text-[13px] leading-5", valid ? "text-paper-sage" : "text-paper-flame")}>
            {valid
              ? `${LESSON_TEXT_MIN} to ${LESSON_TEXT_MAX} characters. ${text.trim().length} now.`
              : text.trim().length < LESSON_TEXT_MIN
                ? `Too short: ${text.trim().length} of at least ${LESSON_TEXT_MIN} characters.`
                : `Too long: ${text.trim().length} of at most ${LESSON_TEXT_MAX} characters.`}
          </p>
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
                onClearError();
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
            {date ? <time dateTime={lesson.createdAt}>{date}</time> : null}
            {lesson.sourceJobId ? (
              <>
                {date ? " · " : null}
                <Link to={`/workers/jobs/${lesson.sourceJobId}`} className={cn("underline underline-offset-2 hover:text-paper-moss", PAPER_FOCUS)}>
                  Source job
                </Link>
              </>
            ) : null}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {proposed && onKeep ? (
              <PaperButton variant="amber" disabled={busy} aria-label={`Keep lesson: ${excerpt}`} onClick={onKeep}>
                Keep
              </PaperButton>
            ) : null}
            <PaperButton
              data-lesson-edit
              disabled={busy}
              aria-label={`Edit lesson: ${excerpt}`}
              onClick={() => {
                setText(lesson.text);
                setConfirmingDelete(false);
                setEditing(true);
              }}
            >
              Edit
            </PaperButton>
            {confirmingDelete ? (
              <>
                <PaperButton data-lesson-confirm variant="danger" disabled={busy} aria-label={`Delete for good? Lesson: ${excerpt}`} onClick={onRemove}>
                  Delete for good?
                </PaperButton>
                <PaperButton
                  disabled={busy}
                  onClick={() => {
                    onClearError();
                    setConfirmingDelete(false);
                  }}
                >
                  Cancel
                </PaperButton>
              </>
            ) : (
              <PaperButton
                data-lesson-delete
                variant="danger"
                disabled={busy}
                aria-label={`${proposed ? "Dismiss" : "Delete"} lesson: ${excerpt}`}
                // A proposed lesson was never approved, so dismissing is one click.
                onClick={proposed ? onRemove : () => setConfirmingDelete(true)}
              >
                {proposed ? "Dismiss" : "Delete"}
              </PaperButton>
            )}
          </div>
        </>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-[13px] leading-5 text-paper-flame">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function FirstTimeApproval({ trust, reviewed }: { trust: AgentTrust; reviewed: readonly AgentReviewedJob[] }) {
  const percent = firstTimePercent(trust);
  if (percent === null) return <p className="text-[14px] leading-6 text-paper-sage">No decided jobs yet.</p>;
  return (
    <div className="space-y-3">
      <p className="text-[14px] leading-6 text-paper-moss">
        <span className="text-[20px] font-semibold tabular-nums">{percent}%</span>{" "}
        <span className="text-paper-sage">
          · {trust.approvedFirstTime} first time of {trust.decided} reviewed
        </span>
      </p>
      <ul className="divide-y divide-paper-stone rounded-md border border-paper-mist">
        {reviewed.slice(0, 5).map(({ job, firstTime }) => (
          <li key={job.id}>
            <Link to={job.href} className={cn("flex items-start justify-between gap-4 px-4 py-3 hover:bg-paper-cream", PAPER_FOCUS)}>
              <span className="block min-w-0 truncate text-[14px] text-paper-moss">{job.objective}</span>
              <Tag tone={firstTime ? "green" : "muted"}>{firstTime ? "first time" : "not first time"}</Tag>
            </Link>
          </li>
        ))}
      </ul>
    </div>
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
