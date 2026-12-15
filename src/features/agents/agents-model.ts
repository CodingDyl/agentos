import type { AgentLesson, AgentSummary, AgentTrust } from "@shared/agent-types";

/** One line on how often this specialist's work is approved without a correction. */
export function trustLabel(trust: AgentTrust): string {
  if (trust.decided === 0) return "No decided jobs yet.";
  const span = trust.decided === 1 ? "1 decided job" : `the last ${trust.decided} decided jobs`;
  return `Approved first time: ${trust.approvedFirstTime} of ${span} · ${trust.sentBack} sent back · ${trust.rejected} rejected`;
}

/** Whole-number share approved first time, or null when nothing is decided (never 0%). */
export function firstTimePercent(trust: AgentTrust): number | null {
  return trust.decided === 0 ? null : Math.round((trust.approvedFirstTime / trust.decided) * 100);
}

export type AgentStatusFilter = "all" | "busy" | "idle";

export function jobsLabel(jobs: number): string {
  return `${jobs} ${jobs === 1 ? "job" : "jobs"} this month`;
}

export function filterAgents(
  agents: readonly AgentSummary[],
  filters: { status: AgentStatusFilter; workspace: string; query: string },
): AgentSummary[] {
  const needle = filters.query.trim().toLowerCase();
  return agents.filter((agent) => {
    if (filters.status === "busy" && agent.openJobs === 0) return false;
    if (filters.status === "idle" && agent.openJobs > 0) return false;
    if (filters.workspace !== "all" && !agent.linkedWorkspaces.includes(filters.workspace)) return false;
    if (!needle) return true;
    return [agent.name, agent.role, agent.mission, agent.id, ...agent.keywords, ...agent.linkedWorkspaces]
      .some((value) => value.toLowerCase().includes(needle));
  });
}

/** Newest first, by when the lesson was filed. Does not change the input. */
export function sortLessonsNewestFirst(lessons: readonly AgentLesson[]): AgentLesson[] {
  return [...lessons].sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));
}

/** Lessons waiting for the owner's OK, and the approved ones, each newest first. */
export function splitLessons(lessons: readonly AgentLesson[]): { proposed: AgentLesson[]; active: AgentLesson[] } {
  const sorted = sortLessonsNewestFirst(lessons);
  return {
    proposed: sorted.filter((lesson) => lesson.status === "proposed"),
    active: sorted.filter((lesson) => lesson.status === "active"),
  };
}

export function parseCsv(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function csv(values: readonly string[]): string {
  return values.join(", ");
}
