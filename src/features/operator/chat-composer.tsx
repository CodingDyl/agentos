import { ArrowUp, Square, TriangleAlert } from "lucide-react";
import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from "react";
import { MAX_CHAT_INPUT, type ChatAgent, type ChatPermissionLevel } from "@shared/chat-types";
import { PaperButton } from "@/components/paper";
import { useChatPermissionLevel, useSetChatPermissionLevel } from "@/lib/agentos/chat";
import type { ModelChoice } from "./chat-model";

/** The three permission levels, as the picker names them. */
const PERMISSION_OPTIONS: readonly { level: ChatPermissionLevel; label: string }[] = [
  { level: "ask", label: "Ask about everything" },
  { level: "cautious", label: "Cautious: ask if risky" },
  { level: "full", label: "Full permission: never ask" },
];

/**
 * Where you type, which agent and model answer, how much they do without
 * asking, and the stop button.
 *
 * The model can change mid-chat: the next turn uses the new one and the
 * conversation carries on. Enter sends, Shift+Enter is a new line, as in any
 * messaging app.
 */
export function ChatComposer({
  agents,
  choice,
  onChoiceChange,
  value,
  onValueChange,
  onSubmit,
  sending,
  running,
  onStop,
  stopping,
  error,
  autoFocusKey,
  lockedAgent,
}: {
  agents: readonly ChatAgent[];
  choice?: ModelChoice;
  onChoiceChange: (choice: ModelChoice) => void;
  value: string;
  onValueChange: (value: string) => void;
  onSubmit: (text: string) => void;
  sending: boolean;
  running: boolean;
  onStop: () => void;
  stopping: boolean;
  error?: string;
  /** Changes when the chat changes, to put the cursor back in the box. */
  autoFocusKey?: string;
  /**
   * The agent an existing chat belongs to. Its models can still change, but
   * the conversation lives in that agent's session: another agent means a new chat.
   */
  lockedAgent?: ChatAgent["id"];
}) {
  const inputId = useId();
  const modelId = useId();
  const permissionId = useId();
  const permission = useChatPermissionLevel();
  const setPermission = useSetChatPermissionLevel();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const agent = agents.find((entry) => entry.id === choice?.agent);
  const unavailable = agent && !agent.available ? agent.unavailableReason ?? `${agent.name} isn't available.` : undefined;
  const busy = sending || running;

  useEffect(() => {
    textarea.current?.focus();
  }, [autoFocusKey]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = value.trim();
    if (text && !busy && choice && !unavailable) onSubmit(text);
  };

  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <form onSubmit={submit} aria-label="Message" className="sticky bottom-0 z-10 bg-paper-white pt-3 pb-3">
      <div className="rounded-md border border-paper-ash bg-paper-white">
        <label htmlFor={inputId} className="sr-only">
          Message
        </label>
        <textarea
          ref={textarea}
          id={inputId}
          value={value}
          rows={2}
          maxLength={MAX_CHAT_INPUT}
          onChange={(event) => onValueChange(event.currentTarget.value)}
          onKeyDown={keys}
          placeholder={
            !agent ? "Message" : `Ask ${agent.name} anything`
          }
          className="block max-h-56 min-h-14 w-full resize-y bg-transparent px-4 py-3 text-[14px] leading-6 text-paper-moss outline-none placeholder:text-paper-ash"
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-paper-stone px-3 py-2">
          <label htmlFor={modelId} className="sr-only">
            Agent and model
          </label>
          <select
            id={modelId}
            value={choice ? `${choice.agent}:${choice.model}` : ""}
            onChange={(event) => {
              const [nextAgent, ...rest] = event.currentTarget.value.split(":");
              onChoiceChange({ agent: nextAgent as ModelChoice["agent"], model: rest.join(":") });
            }}
            disabled={agents.length === 0 || running}
            className="min-h-8 max-w-[60vw] cursor-pointer border border-paper-mist bg-paper-white px-2 text-[13px] font-medium text-paper-moss disabled:cursor-not-allowed disabled:opacity-60"
          >
            {agents.length === 0 ? <option value="">Loading models…</option> : null}
            {agents.map((entry) => (
              <optgroup
                key={entry.id}
                label={
                  lockedAgent && entry.id !== lockedAgent
                    ? `${entry.name} (start a new chat)`
                    : entry.available
                      ? `${entry.name}${entry.billing ? ` · ${entry.billing}` : ""}`
                      : `${entry.name} (unavailable)`
                }
              >
                {entry.models.map((model) => (
                  <option
                    key={model.id}
                    value={`${entry.id}:${model.id}`}
                    disabled={!entry.available || (lockedAgent !== undefined && entry.id !== lockedAgent)}
                    title={model.hint}
                  >
                    {entry.name} {model.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <label htmlFor={permissionId} className="sr-only">
            Permissions
          </label>
          <select
            id={permissionId}
            value={permission.data ?? ""}
            onChange={(event) => setPermission.mutate(event.currentTarget.value as ChatPermissionLevel)}
            disabled={permission.data === undefined || setPermission.isPending}
            title="How much the agent, and Jarvis, does without asking you. It applies to every chat, from the next message."
            className="min-h-8 max-w-[60vw] cursor-pointer border border-paper-mist bg-paper-white px-2 text-[13px] font-medium text-paper-moss disabled:cursor-not-allowed disabled:opacity-60"
          >
            {permission.data === undefined ? <option value="">Permissions…</option> : null}
            {PERMISSION_OPTIONS.map((option) => (
              <option key={option.level} value={option.level}>
                {option.label}
              </option>
            ))}
          </select>

          <p className="hidden min-w-0 flex-1 truncate text-[13px] text-paper-sage md:block">
            {agent?.models.find((model) => model.id === choice?.model)?.hint}
          </p>

          {running ? (
            <PaperButton variant="danger" className="ml-auto min-h-9" onClick={onStop} disabled={stopping} aria-label="Stop the reply">
              <Square className="size-3 fill-current" aria-hidden="true" />
              {stopping ? "Stopping…" : "Stop"}
            </PaperButton>
          ) : (
            <PaperButton type="submit" variant="amber" className="ml-auto min-h-9" disabled={!value.trim() || busy || !choice || Boolean(unavailable)}>
              {sending ? "Sending…" : "Send"}
              <ArrowUp className="size-4" aria-hidden="true" />
            </PaperButton>
          )}
        </div>
      </div>
      {unavailable || error ? (
        <p role="alert" className="mt-2 text-[13px] text-paper-flame-deep">
          {error ?? unavailable}
        </p>
      ) : null}
      {setPermission.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-paper-flame-deep">
          The permission level did not change: {setPermission.error.message}
        </p>
      ) : null}
      {permission.data === "full" ? (
        <p className="mt-2 flex items-start gap-1.5 text-[13px] text-paper-flame-deep">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          Full permission is on. Nothing is asked about: commands, deleting files and sending email all go ahead.
        </p>
      ) : null}
      <AgentAvailability agents={agents} />
    </form>
  );
}

/**
 * Every agent that can't be used right now, and exactly why: where AgentOS
 * looked, and what would fix it. Collapsed, so it costs one line when all is
 * well and answers "why can't I pick Codex?" without a trip to the logs.
 */
function AgentAvailability({ agents }: { agents: readonly ChatAgent[] }) {
  const missing = agents.filter((agent) => !agent.available);
  if (missing.length === 0) return null;
  return (
    <details className="mt-2 text-[13px] text-paper-sage">
      <summary className="cursor-pointer select-none hover:text-paper-moss">
        {missing.length === 1 ? `${missing[0].name} is unavailable` : `${missing.length} agents are unavailable`}: why?
      </summary>
      <ul className="mt-1.5 space-y-1.5 border-l-2 border-paper-mist pl-3">
        {missing.map((agent) => (
          <li key={agent.id}>
            <span className="font-medium text-paper-moss">{agent.name}:</span> {agent.unavailableReason ?? "Not available."}
          </li>
        ))}
      </ul>
    </details>
  );
}
