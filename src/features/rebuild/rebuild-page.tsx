import { useEffect, useId, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Loader2, MessageSquareText, RotateCcw } from "lucide-react";
import {
  BASELINE_STAGE,
  BUILD_MODE_LABEL,
  GATED_STAGES,
  HERO_CONCEPTS,
  REBUILD_FUNCTION_LABEL,
  REBUILD_STAGES,
  WORKER_STAGES,
  type RebuildArtifact,
  type RebuildDesignConcept,
  type RebuildRun,
  type RebuildStage,
} from "@shared/website-rebuild-types";
import { AppShell, PageLoader } from "@/components/os";
import { FieldLabel, PAPER_INPUT, PaperButton, PaperCard, PaperSection, PaperStage, Tag } from "@/components/paper";
import { useNavigationItems } from "@/config/use-navigation";
import { formatRelativeTime } from "@/lib/format";
import { useDecideStage, useRebuild, useRetryStage, useSaveConceptNote, useSetArtBudget, useSkipCapture, useStageWorkers } from "@/lib/agentos/rebuilds";
import { cn } from "@/lib/utils";
import { BaselineReview } from "./baseline-review";
import { BrandKitPanel } from "./brand-kit-panel";
import { FeatureSettingsPanel } from "./feature-settings-panel";
import { conceptLabel } from "./concept-label";
import { ConceptCritique } from "./concept-critique";
import { ConceptViewer, type NoteState } from "./concept-viewer";
import { PreviewPublishActions } from "./preview-publish-actions";
import { ReviewVerdictGate } from "./review-verdict-gate";
import { needsOverride, revisionVerdict } from "./review-verdict-model";
import { PlanEditor } from "./plan-editor";
import { StageStatusTag } from "./rebuild-status";
import { storyboardImages } from "./storyboard-choice-model";
import { ChosenStoryboard, StoryboardReview } from "./storyboard-review";

/**
 * One client website rebuild: its stages, what each produced, what is
 * happening now, and the checkpoints where you approve or ask for changes.
 * It polls while a stage is working, so you can leave it open and follow along.
 */
export function RebuildPage() {
  const navigationItems = useNavigationItems();
  const { id } = useParams<{ id: string }>();
  const rebuild = useRebuild(id);
  const run = rebuild.data;

  return (
    <AppShell navigationItems={navigationItems} pageId="traction" activeHref="/traction" agentState="idle" agentLabel="Agents idle">
      <PaperStage>
        {rebuild.isPending ? (
          <PageLoader variant="page" />
        ) : rebuild.error || !run ? (
          <p role="alert" className="border border-paper-flame-deep p-3 text-paper-flame-deep">
            {rebuild.error?.message ?? "That rebuild could not be found."}
          </p>
        ) : (
          <RebuildView run={run} />
        )}
      </PaperStage>
    </AppShell>
  );
}

/** The whole rebuild. `inWorkspace` drops what the workspace page already shows: the breadcrumb and the workspace link. */
export function RebuildView({ run, inWorkspace = false }: { run: RebuildRun; inWorkspace?: boolean }) {
  const done = run.stages.filter((stage) => stage.status === "complete").length;
  return (
    <div className="grid gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {inWorkspace ? (
            <h2 className="text-[24px] leading-none font-semibold tracking-[-0.01em] text-paper-moss">Website rebuild</h2>
          ) : (
            <>
              <p className="text-[13px] text-paper-sage">
                <Link to="/traction?tab=prospects" className="hover:underline">
                  Traction
                </Link>{" "}
                / Website rebuild
              </p>
              <h1 className="text-[28px] leading-none font-semibold tracking-[-0.02em] text-paper-moss">{run.company}</h1>
            </>
          )}
          <p className="mt-2 max-w-[80ch] text-[13px] leading-5 text-paper-char">
            {run.websiteUrl ? (
              <a href={run.websiteUrl} target="_blank" rel="noopener noreferrer" className="text-paper-blue hover:underline">
                {run.websiteUrl}
              </a>
            ) : (
              "No current website"
            )}{" "}
            · {run.targetMarket} · {run.location} · Goal: {run.conversionGoal} · Building: {BUILD_MODE_LABEL[run.buildMode]}
            {run.buildMode !== "software" && run.requiredFunctions.length > 0 ? ` · Needs: ${run.requiredFunctions.map((value) => REBUILD_FUNCTION_LABEL[value]).join(", ")}` : ""}
          </p>
        </div>
        <div className="text-[13px] text-paper-sage sm:text-right">
          <div className="text-[14px] font-semibold text-paper-moss">
            {done} of {run.stages.length} stages complete
          </div>
          {inWorkspace ? (
            <Link to={`/rebuilds/${encodeURIComponent(run.id)}`} className="text-paper-blue hover:underline">
              Open full page
            </Link>
          ) : run.workspaceSlug ? (
            <Link to={`/workspaces/${encodeURIComponent(run.workspaceSlug)}?tab=documents`} className="text-paper-blue hover:underline">
              Open the workspace
            </Link>
          ) : null}
          <div>
            Skill {run.skillId} v{run.skillVersion}
          </div>
        </div>
      </header>

      <div className="h-1.5 w-full bg-paper-stone" role="progressbar" aria-label="Rebuild progress" aria-valuemin={0} aria-valuemax={run.stages.length} aria-valuenow={done}>
        <div className="h-full bg-paper-blue transition-[width] duration-300" style={{ width: `${run.stages.length > 0 ? (done / run.stages.length) * 100 : 0}%` }} />
      </div>

      <PlanEditor run={run} />

      {/* This run's own stages, in the flow's order: a run from before storyboards has no such stage, and its numbering has no gap. */}
      <ol className="grid gap-3" aria-label="Stages">
        {REBUILD_STAGES.filter((definition) => run.stages.some((entry) => entry.id === definition.id)).map((definition, index) => {
          const stage = run.stages.find((entry) => entry.id === definition.id);
          return stage ? <StageCard key={definition.id} run={run} stage={stage} index={index} /> : null;
        })}
      </ol>

      <div className="grid gap-8 lg:grid-cols-2">
        <DecisionHistory run={run} />
        <ActivityLog run={run} />
      </div>
    </div>
  );
}

function StageCard({ run, stage, index }: { run: RebuildRun; stage: RebuildStage; index: number }) {
  const definition = REBUILD_STAGES.find((entry) => entry.id === stage.id) ?? REBUILD_STAGES[index];
  const retry = useRetryStage(run.id);
  const skip = useSkipCapture(run.id);
  const artifacts = run.artifacts.filter((artifact) => artifact.stage === stage.id && artifact.media === "document");
  // Screenshots of the revision on screen: the latest one once it exists, so an old revision's pictures never pass for the new one.
  const shownRevision = run.artifacts.filter((artifact) => artifact.stage === stage.id && artifact.media === "image").reduce((max, artifact) => Math.max(max, artifact.revision), 0);
  const images = run.artifacts.filter((artifact) => artifact.stage === stage.id && artifact.media === "image" && artifact.revision === shownRevision);
  const revision = run.revisions.filter((entry) => entry.stage === stage.id).at(-1);
  const gated = GATED_STAGES.has(stage.id);

  return (
    <li>
      <PaperCard className={cn("p-4", stage.status === "awaiting_approval" && "border-paper-marigold", stage.status === "blocked" && "border-paper-flame")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2.5 text-[16px] font-semibold text-paper-moss">
              <span className="inline-flex size-6 items-center justify-center bg-paper-blue text-[13px] text-paper-white" aria-hidden="true">
                {stage.status === "complete" ? <CheckCircle2 className="size-3.5" /> : index + 1}
              </span>
              {definition.title}
              <StageStatusTag status={stage.status} />
              {gated && stage.status !== "awaiting_approval" ? (
                <span className="text-[13px] font-normal text-paper-sage" title="When this stage finishes, it waits for you to approve or request changes before the next one starts.">
                  Approval checkpoint
                </span>
              ) : null}
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-paper-sage">{definition.detail}</p>
          </div>
          <div className="text-[13px] text-paper-sage sm:text-right">
            {stage.revision > 0 ? <div>Revision {stage.revision}{gated && stage.approvedRevision ? ` · approved r${stage.approvedRevision}` : ""}</div> : null}
            {stage.attempts > 1 ? <div>{stage.attempts} attempts</div> : null}
            {stage.finishedAt ? <div>{formatRelativeTime(stage.finishedAt)}</div> : null}
          </div>
        </div>

        {stage.status === "in_progress" ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-[13px] text-paper-blue">
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" /> {stage.activity ?? "Working…"}
          </p>
        ) : null}

        {stage.status === "blocked" ? (
          <div role="alert" className="mt-3 flex flex-wrap items-start justify-between gap-3 border border-paper-flame/40 bg-paper-flame/5 p-3 text-[13px] text-paper-char">
            <span className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-paper-flame" aria-hidden="true" />
              {stage.blocker}
            </span>
            <PaperButton onClick={() => retry.mutate({ stage: stage.id })} disabled={retry.isPending}>
              <RotateCcw className="size-3.5" aria-hidden="true" /> {retry.isPending ? "Retrying…" : "Retry"}
            </PaperButton>
            {stage.id === "capture" ? (
              <PaperButton onClick={() => skip.mutate()} disabled={skip.isPending || retry.isPending}>
                {skip.isPending ? "Skipping…" : "Skip this step"}
              </PaperButton>
            ) : null}
            {WORKER_STAGES[stage.id] ? <WorkerSwitch run={run} stage={stage} busy={retry.isPending} onRetry={(worker) => retry.mutate({ stage: stage.id, worker })} /> : null}
            <PreviewPublishActions runId={run.id} stage={stage} busy={retry.isPending || skip.isPending} />
          </div>
        ) : null}
        {stage.workerOverride && stage.status !== "blocked" ? (
          <p className="mt-2 text-[13px] text-paper-sage">Using {stage.workerOverride} for this stage, as you chose.</p>
        ) : null}
        {retry.error || skip.error ? <p className="mt-2 text-[13px] text-paper-flame-deep">{(retry.error ?? skip.error)?.message}</p> : null}

        {revision && stage.status !== "in_progress" ? (
          <p className="mt-3 text-[13px] text-paper-char">
            {revision.summary}
            {revision.worker || revision.ref ? (
              <span className="text-paper-sage">
                {" "}
                ({[revision.worker ? `by ${revision.worker}` : "", revision.ref ? `commit ${revision.ref.slice(0, 7)}` : ""].filter(Boolean).join(", ")})
              </span>
            ) : null}
          </p>
        ) : null}

        {/* The capture stage's images are the brand kit, shown in its own panel. */}
        {images.length > 0 && stage.id !== "hero" && stage.id !== "storyboard" && stage.id !== "capture" && !(stage.id === BASELINE_STAGE && stage.status === "awaiting_approval") ? <ScreenshotGallery images={images} revision={shownRevision} /> : null}
        {stage.id === "capture" && run.brandKit ? <BrandKitPanel run={run} /> : null}
        {stage.id === "functions" ? <FeatureSettingsPanel run={run} /> : null}

        {artifacts.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label={`${definition.title} reports`}>
            {artifacts.map((artifact) => (
              <li key={artifact.id}>
                <Link to={artifact.href} className="inline-flex items-center gap-1.5 border border-paper-mist px-2.5 py-1 text-[13px] text-paper-blue hover:bg-paper-linen">
                  <FileText className="size-3.5" aria-hidden="true" /> {artifact.title}
                  <span className="text-paper-sage">r{artifact.revision}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}

        {stage.id === "hero" && images.length > 0 ? (
          <>
            <p className="mt-3 max-w-[75ch] text-[13px] leading-5 text-paper-char">These are hero-only concepts: the navigation and the hero, nothing below. Use them to judge the font, the style and the imagery. The pages come next, in the build stage.</p>
            {run.storyboardChoice ? <ChosenStoryboard choice={run.storyboardChoice} images={storyboardImages(run.artifacts, run.stages.find((entry) => entry.id === "storyboard"))} compact /> : null}
          </>
        ) : null}
        {stage.id === "storyboard" && stage.status === "awaiting_approval" ? (
          <StoryboardReview run={run} stage={stage} images={images} />
        ) : stage.id === "storyboard" && run.storyboardChoice ? (
          <ChosenStoryboard choice={run.storyboardChoice} images={storyboardImages(run.artifacts, stage)} />
        ) : stage.status === "awaiting_approval" ? stage.id === BASELINE_STAGE ? <BaselineReview run={run} stage={stage} /> : <ReviewPanel run={run} stage={stage} images={images} /> : stage.id === "hero" && images.length > 0 ? <ConceptGallery images={images} chosen={run.heroChoice} branded={Boolean(run.brandKit)} designs={run.designConcepts} /> : null}

        {stage.id === "preview" && run.previewUrl ? (
          <a href={run.previewUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-paper-blue hover:underline">
            {run.previewUrl} <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </PaperCard>
    </li>
  );
}

/**
 * When a worker keeps failing (signed out, out of credits, a bad setting),
 * pick another one for this stage and retry. The choice sticks to the stage
 * until changed, so change requests go to the same worker.
 */
function WorkerSwitch({ run, stage, busy, onRetry }: { run: RebuildRun; stage: RebuildStage; busy: boolean; onRetry: (worker: string) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const workers = useStageWorkers(run.id, stage.id, open);
  const [choice, setChoice] = useState("");
  const options = workers.data?.workers ?? [];
  const picked = choice || options.find((option) => option.available && option.id !== stage.workerOverride)?.id || "";

  if (!open) {
    return (
      <PaperButton onClick={() => setOpen(true)} disabled={busy}>
        Try another worker
      </PaperButton>
    );
  }

  return (
    <div className="basis-full border-t border-paper-flame/30 pt-3">
      {workers.isPending ? (
        <PageLoader variant="compact" />
      ) : workers.error ? (
        <p role="alert" className="text-paper-flame-deep">{workers.error.message}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <label htmlFor={`${id}-worker`} className="grid gap-1">
            <FieldLabel>Retry with</FieldLabel>
            <select id={`${id}-worker`} className={PAPER_INPUT} value={picked} onChange={(event) => setChoice(event.target.value)}>
              {options.map((option) => (
                <option key={option.id} value={option.id} disabled={!option.available}>
                  {option.name}
                  {option.id === stage.workerOverride ? " (current)" : ""}
                  {option.available ? "" : `: ${option.reason ?? "not available"}`}
                </option>
              ))}
            </select>
          </label>
          <PaperButton variant="amber" disabled={busy || !picked} onClick={() => onRetry(picked)}>
            Retry with {options.find((option) => option.id === picked)?.name ?? "this worker"}
          </PaperButton>
          {stage.workerOverride ? (
            <PaperButton disabled={busy} onClick={() => onRetry("plan")}>
              Back to the usual order
            </PaperButton>
          ) : null}
          <PaperButton disabled={busy} onClick={() => setOpen(false)}>
            Cancel
          </PaperButton>
          <p className="basis-full text-[13px] text-paper-sage">
            Unavailable workers are greyed out with the reason; switch them on in Operations → AI Stack. The choice stays with this stage until you change it.
          </p>
        </div>
      )}
    </div>
  );
}

/** Approve or request changes, always naming the revision on screen, so an approval can't land on something unseen. */
function ReviewPanel({ run, stage, images }: { run: RebuildRun; stage: RebuildStage; images: RebuildArtifact[] }) {
  const id = useId();
  const decide = useDecideStage(run.id);
  const saveNote = useSaveConceptNote(run.id);
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<string | undefined>(stage.id === "hero" ? run.heroChoice : undefined);
  const needsChoice = stage.id === "hero";
  const [viewing, setViewing] = useState<string | null>(null);
  // Notes written on this revision survive a refresh: they start from what the server saved.
  const [conceptNotes, setConceptNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(run.conceptNotes.filter((entry) => entry.stage === stage.id && entry.revision === stage.revision).map((entry) => [entry.concept, entry.note])),
  );
  const [noteState, setNoteState] = useState<Record<string, NoteState | undefined>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const latest = useRef(conceptNotes);
  useEffect(() => {
    latest.current = conceptNotes;
  }, [conceptNotes]);

  const flush = (concept: string) => {
    clearTimeout(timers.current[concept]);
    delete timers.current[concept];
    setNoteState((state) => ({ ...state, [concept]: "saving" }));
    saveNote.mutate(
      { revision: stage.revision, concept, note: latest.current[concept] ?? "" },
      { onSuccess: () => setNoteState((state) => ({ ...state, [concept]: "saved" })), onError: () => setNoteState((state) => ({ ...state, [concept]: "error" })) },
    );
  };
  const changeNote = (concept: string, text: string) => {
    setConceptNotes((current) => ({ ...current, [concept]: text }));
    setNoteState((state) => ({ ...state, [concept]: "idle" }));
    clearTimeout(timers.current[concept]);
    timers.current[concept] = setTimeout(() => flush(concept), 700);
  };
  // Anything still waiting to be saved goes out when the panel closes.
  useEffect(
    () => () => {
      for (const concept of Object.keys(timers.current)) {
        clearTimeout(timers.current[concept]);
        void fetch(`/api/rebuilds/${encodeURIComponent(run.id)}/stages/hero/concept-notes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ revision: stage.revision, concept, note: latest.current[concept] ?? "" }),
          keepalive: true,
        }).catch(() => undefined);
      }
    },
    [run.id, stage.revision],
  );

  const written = Object.fromEntries(Object.entries(conceptNotes).filter(([, text]) => text.trim()));
  const hasConceptNotes = Object.keys(written).length > 0;
  const designs = Object.fromEntries(HERO_CONCEPTS.map((concept) => [concept, run.artifacts.filter((artifact) => artifact.stage === "hero" && artifact.title === `${concept} DESIGN.md`).at(-1)]));
  const busy = decide.isPending;
  const verdict = revisionVerdict(run, stage);
  const [override, setOverride] = useState(false);
  const held = needsOverride(verdict) && !override;

  return (
    <div className="mt-4 border-t border-paper-mist pt-4">
      <p className="text-[13px] font-semibold text-paper-moss">Review revision {stage.revision}</p>
      {needsChoice ? (
        <>
          <ConceptNotesSummary notes={written} />
          <ConceptGallery images={images} chosen={choice} onChoose={setChoice} branded={Boolean(run.brandKit)} notes={written} onView={setViewing} designs={run.designConcepts} />
          {choice && written[choice] ? (
            <p className="mt-2 max-w-[75ch] border-l-2 border-paper-ash pl-3 text-[13px] text-paper-char">
              <span className="font-semibold text-paper-moss">Your notes on {conceptLabel(choice)}:</span> <span className="whitespace-pre-wrap">{written[choice]}</span>
            </p>
          ) : null}
          {viewing ? (
            <ConceptViewer
              concept={viewing}
              onConceptChange={(next) => {
                if (timers.current[viewing]) flush(viewing);
                setViewing(next);
              }}
              onClose={() => {
                if (timers.current[viewing]) flush(viewing);
                setViewing(null);
              }}
              images={images}
              designs={designs}
              directions={run.brandKit ? BRANDED_DIRECTION : undefined}
              liveHref={(concept) => `/api/rebuilds/${encodeURIComponent(run.id)}/concept-files/design/${concept}/hero.html`}
              notes={conceptNotes}
              noteState={noteState}
              onNoteChange={changeNote}
              chosen={choice}
              onChoose={setChoice}
            />
          ) : null}
        </>
      ) : null}
      <label htmlFor={`${id}-note`} className="mt-3 block">
        <FieldLabel>{needsChoice ? "Anything that applies to all three? (optional when a concept has notes)" : "What should change? (needed to request changes)"}</FieldLabel>
        <textarea id={`${id}-note`} className={cn(PAPER_INPUT, "min-h-20 w-full max-w-[75ch]")} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <ReviewVerdictGate verdict={verdict} override={override} onOverride={setOverride} />
      {decide.error ? (
        <p role="alert" className="mt-2 text-[13px] text-paper-flame-deep">
          {decide.error.message}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PaperButton
          variant="amber"
          disabled={busy || (needsChoice && !choice) || held}
          onClick={() => decide.mutate({ stage: stage.id, revision: stage.revision, decision: "approve", note: note.trim() || undefined, choice, conceptNotes: hasConceptNotes ? written : undefined, overrideReview: override || undefined })}
        >
          {needsChoice ? (choice ? `Approve and build ${conceptLabel(choice)}` : "Choose a concept to approve") : override ? `Approve revision ${stage.revision} anyway` : `Approve revision ${stage.revision}`}
        </PaperButton>
        <PaperButton
          disabled={busy || (!note.trim() && !hasConceptNotes)}
          onClick={() =>
            decide.mutate(
              { stage: stage.id, revision: stage.revision, decision: "request-changes", note: note.trim() || undefined, conceptNotes: hasConceptNotes ? written : undefined },
              { onSuccess: () => setNote("") },
            )
          }
        >
          Request changes{hasConceptNotes ? ` (${Object.keys(written).length} concept note${Object.keys(written).length === 1 ? "" : "s"})` : ""}
        </PaperButton>
        {needsChoice ? (
          <PaperButton
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Throw away these three concepts and start again with new art directions? They stay in the repo's history.")) return;
              decide.mutate({ stage: stage.id, revision: stage.revision, decision: "request-changes", note: note.trim() || undefined, conceptNotes: hasConceptNotes ? written : undefined, fresh: true }, { onSuccess: () => setNote("") });
            }}
          >
            New concepts
          </PaperButton>
        ) : null}
      </div>
      {needsChoice ? (
        <p className="mt-2 max-w-[75ch] text-[13px] text-paper-sage">Request changes revises these concepts, and a note on one concept redoes only that one. New concepts starts again with different directions, layouts and headlines.</p>
      ) : null}
      {needsChoice ? <ArtBudget run={run} /> : null}
    </div>
  );
}

/** Credits for concept imagery. Off by default: every generation spends real credits. */
function ArtBudget({ run }: { run: RebuildRun }) {
  const id = useId();
  const save = useSetArtBudget(run.id);
  const [credits, setCredits] = useState(String(run.artBudget));
  const parsed = Number(credits);
  const valid = credits.trim() !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100;
  const changed = valid && parsed !== run.artBudget;
  return (
    <form
      className="mt-4 border-t border-paper-mist pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save.mutate(parsed);
      }}
    >
      <label htmlFor={`${id}-credits`} className="block">
        <FieldLabel>Image budget for new concepts (Higgsfield credits)</FieldLabel>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input id={`${id}-credits`} type="number" min={0} max={100} step={0.25} inputMode="decimal" aria-invalid={!valid} aria-describedby={`${id}-hint`} className={cn(PAPER_INPUT, "w-24")} value={credits} onChange={(event) => setCredits(event.target.value)} />
        <PaperButton type="submit" disabled={!changed || save.isPending}>
          {save.isPending ? "Saving…" : "Set budget"}
        </PaperButton>
        <p id={`${id}-hint`} role="status" className={cn("text-[13px]", save.error || !valid ? "text-paper-flame-deep" : "text-paper-sage")}>
          {!valid ? "Enter a number from 0 to 100." : save.error ? save.error.message : `${run.artSpent} of ${run.artBudget} spent on this run. At 0, concepts use the client's photos and imagery made in code.`}
        </p>
      </div>
    </form>
  );
}

/** Which concepts already have notes, so feedback is never lost track of. */
function ConceptNotesSummary({ notes }: { notes: Record<string, string> }) {
  const withNotes = HERO_CONCEPTS.filter((concept) => notes[concept]);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-paper-sage" role="status">
      <MessageSquareText className="size-3.5" aria-hidden="true" />
      {withNotes.length === 0 ? (
        <>Open a concept to leave notes on it.</>
      ) : (
        <>
          Notes on {withNotes.length} of {HERO_CONCEPTS.length}:{" "}
          {withNotes.map((concept) => (
            <Tag key={concept} tone="blue">
              {conceptLabel(concept)}
            </Tag>
          ))}
        </>
      )}
    </p>
  );
}

/** What each concept was asked to do with the client's brand, when there was one. */
const BRANDED_DIRECTION: Record<string, string> = { "concept-a": "Faithful", "concept-b": "Evolved", "concept-c": "Bold" };

/** The three heroes side by side, desktop beside phone. With `onView`, a click opens the concept; with `onChoose`, each also has its own Choose button. */
function ConceptGallery({ images, chosen, onChoose, branded = false, notes, onView, designs = [] }: { images: RebuildArtifact[]; chosen?: string; onChoose?: (concept: string) => void; branded?: boolean; notes?: Record<string, string>; onView?: (concept: string) => void; designs?: readonly RebuildDesignConcept[] }) {
  const link = "inline-flex min-h-8 cursor-pointer items-center text-[13px] font-semibold hover:underline";
  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-3" role={onChoose ? "group" : undefined} aria-label={onChoose ? "Hero concepts" : undefined}>
      {HERO_CONCEPTS.map((concept) => {
        const desktop = images.find((image) => image.path.includes(`-${concept}-desktop`));
        const mobile = images.find((image) => image.path.includes(`-${concept}-mobile`));
        const selected = chosen === concept;
        const shots = (
          <span className="mt-2 grid grid-cols-[1fr_auto] items-start gap-2">
            {desktop ? <img src={desktop.href} alt={`${conceptLabel(concept)} hero at desktop width`} className="w-full border border-paper-mist" loading="lazy" /> : <span className="text-[13px] text-paper-sage">No desktop shot</span>}
            {mobile ? <img src={mobile.href} alt={`${conceptLabel(concept)} hero at phone width`} className="w-16 border border-paper-mist sm:w-20" loading="lazy" /> : null}
          </span>
        );
        return (
          <div key={concept} className={cn("border p-3", selected ? "border-paper-ash bg-paper-white" : "border-paper-mist", onView && !selected && "hover:border-paper-sage")}>
            <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-paper-moss">
              <span>
                {conceptLabel(concept)}
                {branded ? <span className="font-normal text-paper-sage"> · {BRANDED_DIRECTION[concept]}</span> : null}
              </span>
              <span className="flex items-center gap-2">
                {notes?.[concept] ? <Tag tone="blue">Notes</Tag> : null}
                {selected ? <CheckCircle2 className="size-4 text-paper-blue" aria-label="Chosen" /> : null}
              </span>
            </span>
            <ConceptCritique entry={designs.find((entry) => entry.concept === concept)} />
            {onView ? (
              <button type="button" onClick={() => onView(concept)} aria-label={`Open ${conceptLabel(concept)} at desktop and phone width, and add notes`} className="block w-full cursor-pointer text-left">
                {shots}
              </button>
            ) : (
              shots
            )}
            {onView || onChoose ? (
              <span className="mt-2 flex flex-wrap items-center justify-between gap-2">
                {onView ? (
                  <button type="button" onClick={() => onView(concept)} className={cn(link, "text-paper-blue")}>
                    View and add notes
                  </button>
                ) : null}
                {onChoose ? (
                  <button type="button" aria-pressed={selected} onClick={() => onChoose(concept)} className={cn(link, "px-1", selected ? "text-paper-moss" : "text-paper-blue")}>
                    {selected ? "Chosen to build" : "Choose this one"}
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Pages of a built revision, each at desktop and phone width. Click to open full size. */
function ScreenshotGallery({ images, revision }: { images: RebuildArtifact[]; revision: number }) {
  const pages = [...new Set(images.map((image) => image.title.replace(/ \((desktop|mobile)\)$/, "")))];
  return (
    <div className="mt-3">
      <p className="text-[13px] text-paper-sage">Screenshots of revision {revision}</p>
      <ul className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {pages.map((page) => {
          const desktop = images.find((image) => image.title === `${page} (desktop)`);
          const mobile = images.find((image) => image.title === `${page} (mobile)`);
          return (
            <li key={page} className="border border-paper-mist p-2">
              <p className="mb-1 text-[13px] font-semibold text-paper-moss">{page}</p>
              <div className="grid grid-cols-[1fr_auto] items-start gap-2">
                {desktop ? (
                  <a href={desktop.href} target="_blank" rel="noopener noreferrer">
                    <img src={desktop.href} alt={`${page} at desktop width`} className="w-full" loading="lazy" />
                  </a>
                ) : null}
                {mobile ? (
                  <a href={mobile.href} target="_blank" rel="noopener noreferrer">
                    <img src={mobile.href} alt={`${page} at phone width`} className="w-14" loading="lazy" />
                  </a>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The stages of this run that wait for approval, by title: "Storyboards, Hero concepts and Copy and structure". */
function checkpoints(run: RebuildRun): string {
  const titles = REBUILD_STAGES.filter((definition) => definition.gate && run.stages.some((entry) => entry.id === definition.id)).map((definition) => definition.title);
  return titles.length > 1 ? `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)}` : (titles[0] ?? "No stage");
}

function DecisionHistory({ run }: { run: RebuildRun }) {
  const title = (stage: string) => REBUILD_STAGES.find((entry) => entry.id === stage)?.title ?? stage;
  return (
    <PaperSection label="Approvals and feedback" count={run.decisions.length}>
      {run.decisions.length === 0 ? (
        <p className="text-[13px] text-paper-sage">Nothing reviewed yet. {checkpoints(run)} stop here for you.</p>
      ) : (
        <ul className="grid gap-2">
          {[...run.decisions].reverse().map((decision) => (
            <li key={decision.id} className="border-l-2 border-paper-mist pl-3 text-[13px]">
              <span className="font-semibold text-paper-moss">
                {title(decision.stage)} r{decision.revision}: {decision.decision === "approved" ? "approved" : "changes requested"}
              </span>{" "}
              <span className="text-paper-sage">{formatRelativeTime(decision.at)}</span>
              {decision.note ? <p className="mt-0.5 whitespace-pre-wrap text-paper-char">{decision.note}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </PaperSection>
  );
}

function ActivityLog({ run }: { run: RebuildRun }) {
  return (
    <PaperSection label="Activity" count={run.events.length}>
      <ol className="grid max-h-[420px] gap-1.5 overflow-y-auto text-[13px]" aria-label="Activity, newest first">
        {run.events.map((event) => (
          <li key={event.id} className={cn("grid grid-cols-[auto_1fr] gap-3", event.level === "warning" && "text-paper-flame", event.level === "error" && "text-paper-flame-deep")}>
            <time dateTime={event.at} className="text-paper-sage tabular-nums">
              {formatRelativeTime(event.at)}
            </time>
            <span>{event.message}</span>
          </li>
        ))}
      </ol>
    </PaperSection>
  );
}
