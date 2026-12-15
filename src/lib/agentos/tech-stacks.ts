import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StackLibrarySchema, type StackInput, type StackLibrary } from "@shared/tech-stack-types";
import { AgentOSRequestError } from "./client";
import { agentosKeys } from "./queries";

/** The tech stack library. Every write answers with the whole library, so it goes straight into the cache. */

const base = "/api/tech-stacks";
const key = [...agentosKeys.all, "tech-stacks"] as const;

async function call(path: string, method = "GET", body?: unknown): Promise<StackLibrary> {
  let response: Response;
  try {
    // The server takes JSON only, so a write with nothing to say still sends an empty object.
    response = await fetch(`${base}${path}`, method === "GET" ? undefined : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new AgentOSRequestError("The AgentOS data adapter is not responding. Is it running?");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new AgentOSRequestError((payload as { error?: string } | null)?.error ?? "The tech stacks could not be reached.", response.status);
  const parsed = StackLibrarySchema.safeParse(payload);
  if (!parsed.success) throw new AgentOSRequestError("The tech stacks came back in an unexpected shape.");
  return parsed.data;
}

export function useTechStacks() {
  return useQuery({
    queryKey: key,
    queryFn: () => call(""),
    refetchInterval: (query) => (query.state.data?.search.status === "running" ? 3_000 : false),
    networkMode: "always",
    retry: 1,
  });
}

export type StackChange =
  | { type: "search" }
  | { type: "add"; stack: StackInput }
  | { type: "edit"; id: string; stack: StackInput }
  | { type: "default" | "remove" | "keep-found" | "dismiss-found"; id: string };

function send(change: StackChange): Promise<StackLibrary> {
  if (change.type === "search") return call("/search", "POST");
  if (change.type === "add") return call("", "POST", change.stack);
  const id = encodeURIComponent(change.id);
  switch (change.type) {
    case "edit":
      return call(`/${id}`, "PUT", change.stack);
    case "default":
      return call(`/${id}/default`, "POST");
    case "remove":
      return call(`/${id}`, "DELETE");
    case "keep-found":
      return call(`/found/${id}/add`, "POST");
    case "dismiss-found":
      return call(`/found/${id}`, "DELETE");
  }
}

export function useChangeStacks() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async (library) => {
      // A poll already in flight would put the older library back.
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, library);
    },
    networkMode: "always",
    retry: 0,
  });
}
