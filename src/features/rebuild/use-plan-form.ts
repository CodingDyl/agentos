import { useState } from "react";
import { defaultPlan, planProblem, softwareBriefId, type PlanState } from "./plan-model";

/**
 * The plan fields' state for one form. `check` is called on submit: when the
 * plan is not ready it shows the message beside the prompt, moves focus there
 * and returns false.
 */
export function usePlanForm(id: string, initial: PlanState = defaultPlan()) {
  const [plan, setPlan] = useState(initial);
  const [tried, setTried] = useState(false);
  const problem = tried ? planProblem(plan) : undefined;
  const check = (): boolean => {
    if (!planProblem(plan)) return true;
    setTried(true);
    document.getElementById(softwareBriefId(id))?.focus();
    return false;
  };
  return { plan, setPlan, problem, check };
}
