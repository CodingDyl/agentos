import { ArrowRight, MessageSquare, PenLine } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { usesWebsiteFlow, type BoardId, type ProjectStart } from "@shared/project-start-types";
import { PROJECT_KIND_LABEL } from "@shared/tech-stack-types";
import { PageLoader, PAPER_INPUT, PaperButton, PaperEmpty, PaperError, PaperNotice, PaperSection, SegmentedControl, Tag } from "@/components/paper";
import { useChatPanel } from "@/features/chat-panel/chat-panel-context";
import { ReferencePicker } from "@/features/rebuild/reference-picker";
import { StackMenu } from "@/features/tech-stacks";
import { useChatAgents, useCreateChat, useSendChatMessage } from "@/lib/agentos/chat";
import { useChangeStart, useProjectStart } from "@/lib/agentos/project-start";
import { useTaste, useUpdateTaste } from "@/lib/agentos/taste";
import { useTechStacks } from "@/lib/agentos/tech-stacks";
import { cn } from "@/lib/utils";
import { StoryboardEditor, StoryboardView } from "./storyboard-board";

/**
 * Start: references, then storyboards, then building.
 *
 * Nothing here is a gate. References can be added at any point, a stack can be
 * changed, an approved storyboard can be reopened, and "Build in chat" works
 * before one is approved: the chat then helps to settle it.
 */
export function StartTab({ slug }: { slug: string }) {
  const view = useProjectStart(slug);
  if (view.isPending) return <PageLoader variant="compact" />;
  if (!view.data) return <PaperError headingLevel="h2" title="The start of this project could not be read" detail={view.error?.message} onRetry={() => void view.refetch()} isRetrying={view.isFetching} />;
  const { start, chatPrompt } = view.data;
  if (!start) return <PaperEmpty description="This workspace was not made as a new project, so it has no references or storyboards here." />;

  return (
    <div className="max-w-[1100px] space-y-12">
      <div className="space-y-6">
        <p className="max-w-[68ch] text-[14px] leading-6 whitespace-pre-line text-paper-char">{start.brief}</p>
        <Stack start={start} />
      </div>
      <References slug={slug} />
      <Storyboards start={start} chatPrompt={chatPrompt} />
    </div>
  );
}

function Stack({ start }: { start: ProjectStart }) {
  const library = useTechStacks();
  const change = useChangeStart(start.slug);
  const [choosing, setChoosing] = useState(false);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] leading-6 text-paper-char">
        <Tag tone="blue">{PROJECT_KIND_LABEL[start.kind]}</Tag>
        <span>
          Built with <span className="font-medium text-paper-moss">{start.stack.name}</span>
        </span>
        <PaperButton aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          {choosing ? "Close" : "Change stack"}
        </PaperButton>
      </div>
      {choosing ? (
        <div className="mt-3 max-w-[44rem]">
          {library.data ? (
            <StackMenu name="start-stack" stacks={library.data.stacks} kind={start.kind} value={change.isPending && change.variables.type === "stack" ? change.variables.stackId : start.stack.id} onChange={(stackId) => change.mutate({ type: "stack", stackId })} />
          ) : (
            <p className="text-[14px] text-paper-sage">{library.error?.message ?? "Reading your tech stacks…"}</p>
          )}
          {change.error ? (
            <p role="alert" className="mt-3 text-[14px] leading-6 text-paper-flame-deep">
              {change.error.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function References({ slug }: { slug: string }) {
  // The whole vault, filtered here: the picker reads the same list, so the two
  // can never disagree about what exists.
  const vault = useTaste();
  const update = useUpdateTaste();
  const [changing, setChanging] = useState(false);
  const all = vault.data ?? [];
  const attached = all.filter((asset) => asset.attachedTo.includes(slug));
  const ids = attached.map((asset) => asset.id);

  const change = (next: string[]) => {
    for (const asset of all) {
      const before = ids.includes(asset.id);
      const after = next.includes(asset.id);
      if (before !== after) update.mutate({ id: asset.id, patch: { attachedTo: after ? [...asset.attachedTo, slug] : asset.attachedTo.filter((entry) => entry !== slug) } });
    }
    // Just uploaded: the vault list has not come back with it yet.
    for (const id of next) if (!all.some((asset) => asset.id === id)) update.mutate({ id, patch: { attachedTo: [slug] } });
  };

  return (
    <PaperSection
      label="References"
      count={attached.length || undefined}
      action={
        <PaperButton aria-expanded={changing} onClick={() => setChanging(!changing)}>
          {changing ? "Done" : attached.length > 0 ? "Change" : "Add references"}
        </PaperButton>
      }
    >
      {update.error ? (
        <p role="alert" className="mb-4 text-[14px] leading-6 text-paper-flame-deep">
          {update.error.message}
        </p>
      ) : null}
      {changing ? (
        <ReferencePicker value={ids} onChange={change} />
      ) : vault.error ? (
        <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
          {vault.error.message}
        </p>
      ) : attached.length > 0 ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {attached.map((asset) => (
            <li key={asset.id} className="aspect-square overflow-hidden rounded-md bg-paper-stone">
              <img src={asset.thumbnailUrl} alt={asset.notes ? `${asset.filename}: ${asset.notes}` : asset.filename} loading="lazy" className="size-full object-cover" />
            </li>
          ))}
        </ul>
      ) : vault.isPending ? null : (
        <p className="text-[14px] leading-6 text-paper-char">Add links or pictures you like. The storyboards take their structure from them.</p>
      )}
    </PaperSection>
  );
}

const LETTER: Record<BoardId, string> = { a: "A", b: "B", c: "C" };

function Storyboards({ start, chatPrompt }: { start: ProjectStart; chatPrompt?: string }) {
  const change = useChangeStart(start.slug);
  const [picked, setPicked] = useState<BoardId>(start.approved?.boardId ?? "a");
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState("");
  const running = start.drawing.status === "running";
  const websiteFlow = usesWebsiteFlow(start);
  const board = start.boards.find((entry) => entry.id === (start.approved?.boardId ?? picked)) ?? start.boards[0];
  const busy = running || change.isPending;
  const draw = (boardId?: BoardId) => change.mutate({ type: "draw", boardId, note: note.trim() || undefined }, { onSuccess: () => setNote("") });
  const problem = change.error?.message ?? (start.drawing.status === "failed" ? start.drawing.error : undefined);

  return (
    <PaperSection label="Storyboards" action={start.approved ? <Tag tone="green">Approved</Tag> : undefined}>
      <div className="space-y-6">
        {websiteFlow && !start.approved ? (
          <PaperNotice>
            For a full marketing site, the website build takes it from storyboard to a private preview.{" "}
            <Link to={`/delivery/${encodeURIComponent(start.slug)}`} className="os-focus-ring inline-flex items-center gap-1 rounded-md font-medium text-paper-blue underline-offset-4 hover:underline">
              Open the website build <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </PaperNotice>
        ) : null}

        <div aria-live="polite" className="empty:hidden">
          {running ? (
            <PaperNotice>{start.drawing.boardId ? `Drawing storyboard ${LETTER[start.drawing.boardId]} again.` : "Drawing three storyboards."} This can take a few minutes. You can leave this page.</PaperNotice>
          ) : problem && !editing ? (
            <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
              {problem}
            </p>
          ) : null}
        </div>

        {board && !editing && !start.approved ? (
          <SegmentedControl label="Storyboard" value={board.id} onChange={setPicked} options={start.boards.map((entry) => ({ value: entry.id, label: `${LETTER[entry.id]}: ${entry.name}` }))} />
        ) : null}

        {board && editing ? (
          <StoryboardEditor
            key={board.id}
            board={board}
            pending={change.isPending}
            error={change.error?.message}
            onCancel={() => {
              change.reset();
              setEditing(false);
            }}
            onSave={(draft) => change.mutate({ type: "edit", boardId: board.id, version: board.version, board: draft }, { onSuccess: () => setEditing(false) })}
          />
        ) : board ? (
          <StoryboardView board={board} kind={start.kind} />
        ) : running ? null : (
          <p className="max-w-[64ch] text-[14px] leading-6 text-paper-char">Claude draws three different ways to make this, from your words and your references. Then you change them together until one is right.</p>
        )}

        {editing ? null : start.approved ? (
          <div className="flex flex-wrap items-center gap-2">
            <BuildInChat prompt={chatPrompt} primary />
            <Link to={`/workspaces/${encodeURIComponent(start.slug)}?tab=tasks`} className="os-focus-ring inline-flex min-h-10 items-center rounded-md px-3 text-[14px] font-medium text-paper-blue underline-offset-4 hover:underline">
              See the tasks
            </Link>
            <PaperButton disabled={busy} onClick={() => change.mutate({ type: "reopen" })}>
              Reopen storyboards
            </PaperButton>
          </div>
        ) : (
          <div className="space-y-4">
            {board ? (
              <div className="flex flex-wrap gap-2">
                <PaperButton variant="amber" disabled={busy} onClick={() => change.mutate({ type: "approve", boardId: board.id })}>
                  Approve {LETTER[board.id]}
                </PaperButton>
                <PaperButton
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    change.reset();
                    setEditing(true);
                  }}
                >
                  <PenLine className="size-3.5" aria-hidden="true" />
                  Edit by hand
                </PaperButton>
                <BuildInChat prompt={chatPrompt} label="Talk it through" />
              </div>
            ) : null}
            <label className="block max-w-[44rem]">
              <span className="mb-1.5 block text-[13px] leading-5 font-medium text-paper-char">{board ? "What should change?" : "Anything to keep in mind? (optional)"}</span>
              <textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} maxLength={4000} disabled={busy} placeholder={board ? "Put the booking on the first screen. Take the login out." : ""} className={cn(PAPER_INPUT, "block w-full resize-y py-2.5 leading-6")} />
            </label>
            <div className="flex flex-wrap gap-2">
              {board ? (
                <PaperButton variant="ghost" disabled={busy || !note.trim()} onClick={() => draw(board.id)}>
                  Redraw {LETTER[board.id]}
                </PaperButton>
              ) : null}
              <PaperButton variant={board ? "quiet" : "amber"} disabled={busy} onClick={() => draw()}>
                {board ? "Draw three new ones" : running ? "Drawing…" : "Draw storyboards"}
              </PaperButton>
              {board ? null : <BuildInChat prompt={chatPrompt} label="Talk it through" />}
            </div>
          </div>
        )}
      </div>
    </PaperSection>
  );
}

/** Opens a new Claude chat beside this page, with the brief, stack and storyboard already said. */
function BuildInChat({ prompt, primary = false, label = "Build in chat" }: { prompt?: string; primary?: boolean; label?: string }) {
  const agents = useChatAgents();
  const create = useCreateChat();
  const send = useSendChatMessage();
  const panel = useChatPanel();
  const claude = agents.data?.find((agent) => agent.id === "claude");
  const error = create.error ?? send.error;

  const begin = async () => {
    if (!prompt || !claude) return;
    try {
      const chat = await create.mutateAsync({ agent: "claude", model: claude.defaultModel });
      await send.mutateAsync({ id: chat.id, text: prompt });
      panel.setChatId(chat.id);
      panel.open();
    } catch {
      // Shown below from the mutation's own error.
    }
  };

  return (
    <>
      <PaperButton variant={primary ? "amber" : "quiet"} disabled={!prompt || !claude?.available || create.isPending || send.isPending} title={claude && !claude.available ? claude.unavailableReason : undefined} onClick={() => void begin()}>
        <MessageSquare className="size-3.5" aria-hidden="true" />
        {create.isPending || send.isPending ? "Opening…" : label}
      </PaperButton>
      {error ? (
        <p role="alert" className="w-full text-[14px] leading-6 text-paper-flame-deep">
          {error.message}
        </p>
      ) : null}
    </>
  );
}
