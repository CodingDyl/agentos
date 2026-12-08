import { useState } from "react";
import type { Chat, ChatAgent, ChatPageContext } from "@shared/chat-types";
import { useChat, useCreateChat, useDecideApproval, useSendChatMessage, useStartChatRun, useStopChat } from "@/lib/agentos/chat";
import { chatModelChoice, initialModelChoice, parseSlashRun, type ModelChoice } from "./chat-model";

/**
 * One conversation, wherever it is shown: the Operator page or the ⌘J panel.
 *
 * Holds what both need: the chat, the agent and model,
 * and sending (which starts the chat on the first message). The screens
 * differ only in layout and in where a new chat goes once it exists.
 */

const REMEMBERED_MODEL = "agentos.chat.model";

function rememberedModel(): Partial<ModelChoice> | undefined {
  try {
    const raw = window.localStorage.getItem(REMEMBERED_MODEL);
    return raw ? (JSON.parse(raw) as Partial<ModelChoice>) : undefined;
  } catch {
    return undefined;
  }
}

function remember(choice: ModelChoice): void {
  try {
    window.localStorage.setItem(REMEMBERED_MODEL, JSON.stringify(choice));
  } catch {
    // Private windows and blocked storage: the defaults are fine.
  }
}

export function useChatConversation({
  chatId,
  agents,
  onCreated,
  pageContext,
}: {
  chatId?: string;
  agents: readonly ChatAgent[];
  /** A new chat now exists: show it at its own address. */
  onCreated: (id: string) => void;
  /** Where the operator is, read at the moment they send. */
  pageContext?: () => ChatPageContext | undefined;
}) {
  const chat = useChat(chatId);
  const create = useCreateChat();
  const send = useSendChatMessage();
  const startRun = useStartChatRun();
  const stop = useStopChat(chatId);
  const decide = useDecideApproval(chatId);

  const [override, setOverride] = useState<ModelChoice>();

  const current: Chat | undefined = chat.data;
  const choice: ModelChoice | undefined = override ?? (current ? chatModelChoice(agents, current) : initialModelChoice(agents, rememberedModel()));
  const running = current?.status === "running";

  /** Resolves true once sent, so the caller can clear the box. */
  const submit = async (text: string, start?: { choice: ModelChoice }, spoken = false): Promise<boolean> => {
    // `start` picks the agent for a new chat without changing the remembered choice (Jarvis wants Claude).
    if (!choice && !start) return false;
    if (!start && choice) remember(choice);
    try {
      let id = chatId;
      if (!id) id = (await create.mutateAsync(start ? start.choice : (choice as ModelChoice))).id;
      // `/run`, `/plan`, `/ask`: a planned Operator run, not a message to the agent.
      const slash = parseSlashRun(text);
      if (slash) await startRun.mutateAsync({ id, ...slash });
      // Spoken to Jarvis: Jev routes that turn, whatever the picker says.
      else if (spoken) await send.mutateAsync({ id, text, routed: true, context: pageContext?.() });
      else await send.mutateAsync({ id, text, model: current && choice && choice.model !== current.model ? choice.model : undefined, context: pageContext?.() });
      if (!chatId) onCreated(id);
      return true;
    } catch {
      // Shown under the composer from the mutation's own error.
      return false;
    }
  };

  return {
    chat,
    current,
    messages: current?.messages ?? [],
    running,
    choice,
    setChoice: setOverride,
    submit,
    sending: create.isPending || send.isPending,
    stop,
    decide,
    error: create.error?.message ?? send.error?.message ?? startRun.error?.message ?? stop.error?.message ?? decide.error?.message,
  };
}
