import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  FolderInspectionSchema,
  FolderListSchema,
  ProjectStartViewSchema,
  type BoardId,
  type NewProjectInput,
  type StoryboardDraft,
} from "@shared/project-start-types";
import { AgentOSRequestError } from "./client";
import { agentosKeys } from "./queries";

/** Starting a project: a new one, an existing folder, and the Start tab that follows. */

const CreatedSchema = z.object({ slug: z.string(), warnings: z.array(z.string()) });
export type CreatedProject = z.infer<typeof CreatedSchema>;

async function call<T>(path: string, schema: z.ZodType<T>, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, method === "GET" ? undefined : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new AgentOSRequestError("The AgentOS data adapter is not responding. Is it running?");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new AgentOSRequestError((payload as { error?: string } | null)?.error ?? "The project could not be reached.", response.status);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new AgentOSRequestError("The project came back in an unexpected shape.");
  return parsed.data;
}

function useMakeProject<T>(path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: T) => call(path, CreatedSchema, "POST", input),
    onSuccess: () => {
      for (const queryKey of [agentosKeys.projects(), agentosKeys.dashboard(), agentosKeys.missionControl(), agentosKeys.designs()]) void client.invalidateQueries({ queryKey });
    },
    networkMode: "always",
    retry: 0,
  });
}

export const useNewProject = () => useMakeProject<NewProjectInput>("/api/project-start/new");
export const useImportProject = () => useMakeProject<{ path: string; name: string; goal?: string }>("/api/project-start/import");

/** Folders in the projects folder that no one has to type the path of. */
export function useProjectFolders() {
  return useQuery({ queryKey: [...agentosKeys.all, "project-folders"], queryFn: () => call("/api/project-start/folders", FolderListSchema), networkMode: "always", retry: 1 });
}

export function useInspectFolder() {
  return useMutation({ mutationFn: (path: string) => call("/api/project-start/inspect", FolderInspectionSchema, "POST", { path }), networkMode: "always", retry: 0 });
}

const startKey = (slug: string) => [...agentosKeys.all, "project-start", slug] as const;
const startPath = (slug: string) => `/api/projects/${encodeURIComponent(slug)}/start`;

/** How this workspace started, or `start: null` for one that did not start here. */
export function useProjectStart(slug: string) {
  return useQuery({
    queryKey: startKey(slug),
    queryFn: () => call(startPath(slug), ProjectStartViewSchema),
    enabled: slug.length > 0,
    // Until one is approved, a chat beside the page may be changing the storyboards too.
    refetchInterval: (query) => {
      const start = query.state.data?.start;
      return !start || start.approved ? false : start.drawing.status === "running" ? 3_000 : 10_000;
    },
    networkMode: "always",
    retry: 1,
  });
}

export type StartChange =
  | { type: "draw"; boardId?: BoardId; note?: string }
  | { type: "edit"; boardId: BoardId; version: number; board: StoryboardDraft }
  | { type: "approve"; boardId: BoardId }
  | { type: "reopen" }
  | { type: "stack"; stackId: string };

export function useChangeStart(slug: string) {
  const client = useQueryClient();
  const base = startPath(slug);
  return useMutation({
    mutationFn: (change: StartChange) => {
      switch (change.type) {
        case "draw":
          return call(`${base}/boards`, ProjectStartViewSchema, "POST", { boardId: change.boardId, note: change.note });
        case "edit":
          return call(`${base}/boards/${change.boardId}`, ProjectStartViewSchema, "PUT", { version: change.version, board: change.board });
        case "approve":
          return call(`${base}/approve`, ProjectStartViewSchema, "POST", { boardId: change.boardId });
        case "reopen":
          return call(`${base}/reopen`, ProjectStartViewSchema, "POST");
        case "stack":
          return call(`${base}/stack`, ProjectStartViewSchema, "POST", { stackId: change.stackId });
      }
    },
    onSuccess: async (view, change) => {
      await client.cancelQueries({ queryKey: startKey(slug) });
      client.setQueryData(startKey(slug), view);
      // Approving writes tasks and a decision; a new stack writes a decision.
      if (change.type === "approve" || change.type === "stack") void client.invalidateQueries({ queryKey: agentosKeys.project(slug) });
    },
    networkMode: "always",
    retry: 0,
  });
}
