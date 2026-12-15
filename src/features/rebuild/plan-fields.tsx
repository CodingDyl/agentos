import { REBUILD_FUNCTION_LABEL, type BuildMode } from "@shared/website-rebuild-types";
import { FieldLabel, PAPER_FOCUS, PAPER_INPUT } from "@/components/paper";
import { cn } from "@/lib/utils";
import { ReferencePicker } from "./reference-picker";
import { BUILD_MODES, FEATURE_OPTIONS, SOFTWARE_BRIEF_MAX, briefCount, softwareBriefId, type PlanState } from "./plan-model";

/**
 * What a rebuild is for, shared by every place one starts and by "Change the
 * plan": references first (optional), then the mode, then the prompt or the
 * features that mode uses. Each mode keeps what was typed under it.
 */
export function BuildPlanFields({ id, plan, onPlan, problem, locked = false }: { id: string; plan: PlanState; onPlan: (next: PlanState) => void; problem?: string; locked?: boolean }) {
  return (
    <>
      <section aria-label="References, optional" className="grid gap-2">
        <p className="max-w-[72ch] text-[13px] leading-5 text-paper-sage">
          <span className="font-medium text-paper-char">Optional.</span> Sites or images whose look you like. The workers see them from the first stage. Skip this if you have none.
        </p>
        <ReferencePicker value={plan.referenceAssetIds} onChange={(referenceAssetIds) => onPlan({ ...plan, referenceAssetIds })} disabled={locked} />
      </section>

      <fieldset className="grid min-w-0 gap-2" disabled={locked}>
        <legend>
          <FieldLabel>What to build</FieldLabel>
        </legend>
        <div className="grid gap-2">
          {BUILD_MODES.map((mode) => {
            const checked = plan.mode === mode.value;
            return (
              <label
                key={mode.value}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)]",
                  checked ? "border-paper-ash bg-paper-white" : "border-paper-mist hover:border-paper-sage",
                )}
              >
                <input type="radio" name={`${id}-mode`} value={mode.value} checked={checked} onChange={() => onPlan({ ...plan, mode: mode.value as BuildMode })} className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[14px] leading-5 font-medium text-paper-moss">{mode.label}</span>
                  <span className="block text-[13px] leading-5 text-paper-sage">{mode.line}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {plan.mode === "software" ? <SoftwareBrief id={id} value={plan.softwareBrief} onChange={(softwareBrief) => onPlan({ ...plan, softwareBrief })} problem={problem} disabled={locked} /> : <FeatureTicks id={id} plan={plan} onPlan={onPlan} locked={locked} />}
    </>
  );
}

function FeatureTicks({ id, plan, onPlan, locked }: { id: string; plan: PlanState; onPlan: (next: PlanState) => void; locked: boolean }) {
  const mode = plan.mode === "website_crm" ? "website_crm" : "website";
  const chosen = plan.features[mode];
  const toggle = (value: (typeof FEATURE_OPTIONS)[typeof mode][number], on: boolean) =>
    onPlan({ ...plan, features: { ...plan.features, [mode]: on ? [...chosen, value] : chosen.filter((entry) => entry !== value) } });
  return (
    <fieldset className="min-w-0" disabled={locked}>
      <legend>
        <FieldLabel>{mode === "website_crm" ? "Features, including the admin portal" : "Functions the site needs"}</FieldLabel>
      </legend>
      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
        {FEATURE_OPTIONS[mode].map((value) => (
          <label key={value} htmlFor={`${id}-fn-${value}`} className="inline-flex min-h-11 cursor-pointer items-center gap-2">
            <input id={`${id}-fn-${value}`} type="checkbox" className="size-4" checked={chosen.includes(value)} onChange={(event) => toggle(value, event.target.checked)} />
            {REBUILD_FUNCTION_LABEL[value]}
          </label>
        ))}
      </div>
      <p className="mt-1 max-w-[75ch] text-[13px] leading-5 text-paper-sage">
        {mode === "website_crm" ? "The CRM, quotes and bookings live in an admin portal inside the same site. " : ""}
        Every function you tick is built. Until the client's accounts are connected it runs on sample data, marked as a demo; the shop never takes payments until then.
      </p>
    </fieldset>
  );
}

function SoftwareBrief({ id, value, onChange, problem, disabled }: { id: string; value: string; onChange: (next: string) => void; problem?: string; disabled: boolean }) {
  const count = briefCount(value);
  const field = softwareBriefId(id);
  return (
    <div className="grid gap-1">
      <label htmlFor={field} className="block">
        <FieldLabel>What should the software do?</FieldLabel>
      </label>
      <p id={`${field}-hint`} className="max-w-[75ch] text-[13px] leading-5 text-paper-sage">
        Write it as you would brief a developer: who uses it, what they do in it, and what it must never get wrong. Example: a quote builder that turns an enquiry into a priced quote the client can accept, and a booking admin where staff see and move every appointment, both inside the site.
      </p>
      <textarea
        id={field}
        value={value}
        disabled={disabled}
        maxLength={SOFTWARE_BRIEF_MAX}
        rows={10}
        aria-invalid={Boolean(problem)}
        aria-describedby={`${field}-hint ${field}-count${problem ? ` ${field}-problem` : ""}`}
        onChange={(event) => onChange(event.target.value)}
        className={cn(PAPER_INPUT, PAPER_FOCUS, "block min-h-48 w-full max-w-[75ch] resize-y py-2.5", problem && "border-paper-flame-deep")}
      />
      <div className="flex max-w-[75ch] flex-wrap items-start justify-between gap-x-4">
        <p id={`${field}-problem`} role={problem ? "alert" : undefined} className="min-h-5 text-[13px] leading-5 text-paper-flame-deep">
          {problem ?? ""}
        </p>
        <p id={`${field}-count`} className={cn("ml-auto text-[13px] leading-5 tabular-nums", count.near ? "font-medium text-paper-flame" : "text-paper-sage")}>
          {count.label}
        </p>
      </div>
    </div>
  );
}
