import { useId, useState } from "react";
import { CheckCircle2, SlidersHorizontal } from "lucide-react";
import { BUILD_MODE_LABEL, REBUILD_FUNCTION_LABEL, type RebuildRun } from "@shared/website-rebuild-types";
import { PaperButton } from "@/components/paper";
import { usePlanRebuild } from "@/lib/agentos/rebuilds";
import { BuildPlanFields } from "./plan-fields";
import { planChangeState, planFromRun, planValues } from "./plan-model";
import { usePlanForm } from "./use-plan-form";

/**
 * "Change the plan" on a run that already exists: the same fields as the start
 * form, saved to the plan route. When the server would refuse, the button is
 * off and the reason sits beside it. A run from before storyboards can also be
 * started again from them.
 */
export function PlanEditor({ run }: { run: RebuildRun }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const state = planChangeState(run);
  const summary = [BUILD_MODE_LABEL[run.buildMode], run.buildMode !== "software" && run.requiredFunctions.length > 0 ? run.requiredFunctions.map((value) => REBUILD_FUNCTION_LABEL[value]).join(", ") : "", run.referenceAssetIds.length > 0 ? `${run.referenceAssetIds.length} reference${run.referenceAssetIds.length === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");

  return (
    <section aria-label="Plan" className="grid gap-3 border border-paper-mist bg-paper-linen px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[13px] leading-5 text-paper-char">
          <span className="font-semibold text-paper-moss">Plan:</span> {summary}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {saved && !open ? (
            <span role="status" className="inline-flex items-center gap-1 text-[13px] text-paper-green">
              <CheckCircle2 className="size-3.5" aria-hidden="true" /> {state.canStartStoryboards ? "Plan saved. Nothing has started yet." : "Plan saved."}
            </span>
          ) : null}
          <PaperButton aria-expanded={open} disabled={!state.allowed} onClick={() => { setSaved(false); setOpen((value) => !value); }}>
            <SlidersHorizontal className="size-3.5" aria-hidden="true" /> {open ? "Close" : "Change the plan"}
          </PaperButton>
        </div>
      </div>
      {!state.allowed ? <p className="text-[13px] leading-5 text-paper-sage">{state.reason}</p> : null}
      {open && state.allowed ? <PlanForm run={run} canStartStoryboards={state.canStartStoryboards} storyboardReason={state.storyboardReason} onDone={() => { setOpen(false); setSaved(true); }} onCancel={() => setOpen(false)} /> : null}
    </section>
  );
}

function PlanForm({ run, canStartStoryboards, storyboardReason, onDone, onCancel }: { run: RebuildRun; canStartStoryboards: boolean; storyboardReason?: string; onDone: () => void; onCancel: () => void }) {
  const id = useId();
  const save = usePlanRebuild(run.id);
  const { plan, setPlan, problem, check } = usePlanForm(id, planFromRun(run));
  const submit = (startStoryboards: boolean) => {
    if (!check()) return;
    save.mutate({ ...planValues(plan), startStoryboards }, { onSuccess: onDone });
  };

  return (
    <form
      aria-label="Change the plan"
      className="grid gap-4 border-t border-paper-mist pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <BuildPlanFields id={id} plan={plan} onPlan={setPlan} problem={problem} locked={save.isPending} />
      {save.error ? (
        <p role="alert" className="border border-paper-flame-deep p-3 text-[13px] text-paper-flame-deep">
          {save.error.message}
        </p>
      ) : null}
      <p className="max-w-[75ch] text-[13px] leading-5 text-paper-sage">Changes apply to work that has not run yet. Anything already made stays as it is until that stage is redone.</p>
      {canStartStoryboards ? (
        <p className="max-w-[75ch] text-[13px] leading-5 text-paper-char">
          This run was started before storyboards. Starting again saves the plan above, then draws three storyboards before the hero is designed. Kept: the capture, the research, any hero concepts already made and your notes on them. Nothing is deleted.
        </p>
      ) : storyboardReason ? (
        <p className="text-[13px] leading-5 text-paper-sage">Storyboards: {storyboardReason}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        {/* Not the submit button: Enter in a field saves, it never starts a job. */}
        {canStartStoryboards ? (
          <PaperButton variant="amber" disabled={save.isPending} onClick={() => submit(true)}>
            Start again from storyboards
          </PaperButton>
        ) : null}
        <PaperButton type="submit" variant={canStartStoryboards ? "ghost" : "amber"} disabled={save.isPending}>
          {save.isPending ? "Saving…" : canStartStoryboards ? "Save the plan only" : "Save the plan"}
        </PaperButton>
        <PaperButton variant="quiet" onClick={onCancel} disabled={save.isPending}>
          Cancel
        </PaperButton>
      </div>
    </form>
  );
}
