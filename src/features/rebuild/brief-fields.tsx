import { FieldLabel, PAPER_INPUT } from "@/components/paper";
import { BuildPlanFields } from "./plan-fields";
import type { PlanState } from "./plan-model";

/** What the starting values of the brief are. `company` is left out when the workspace already names the client. */
export interface BriefDefaults {
  company?: string;
  websiteUrl: string;
  targetMarket: string;
}

/**
 * The rebuild's brief: references, what to build (and its features or prompt),
 * then who the client is and what the site is for. Shared by every place a
 * rebuild can start, so they all ask the same questions.
 */
export function RebuildBriefFields({ id, defaults, plan, onPlan, problem }: { id: string; defaults: BriefDefaults; plan: PlanState; onPlan: (next: PlanState) => void; problem?: string }) {
  const field = (name: string, label: string, defaultValue: string, hint?: string, type = "text", required = true) => (
    <label className="block" htmlFor={`${id}-${name}`}>
      <FieldLabel>{label}</FieldLabel>
      <input id={`${id}-${name}`} name={name} type={type} required={required} className={`${PAPER_INPUT} w-full`} defaultValue={defaultValue} />
      {hint ? <span className="mt-0.5 block text-[13px] text-paper-sage">{hint}</span> : null}
    </label>
  );

  return (
    <>
      <BuildPlanFields id={id} plan={plan} onPlan={onPlan} problem={problem} />
      <h3 className="text-[14px] leading-5 font-semibold text-paper-moss">About the client</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {defaults.company !== undefined ? field("company", "Company", defaults.company) : null}
        {field("websiteUrl", "Current website (optional)", defaults.websiteUrl, "Leave empty if they have none. A Facebook or other social page is fine: reading the site is skipped.", "url", false)}
        {field("targetMarket", "Target market", defaults.targetMarket, "Who they sell to, e.g. homeowners needing an electrician")}
        {field("location", "Location", "", "Town or area they serve")}
        {field("conversionGoal", "Main goal for visitors", "Get in touch", "What a visitor should do, e.g. book a call-out")}
        {field("designTemplate", "DESIGN.md template", "DESIGN.md", "Path to the DESIGN.md whose structure the three concepts follow")}
      </div>
    </>
  );
}
