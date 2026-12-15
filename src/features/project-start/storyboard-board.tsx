import { ArrowLeft, ArrowRight, Plus, X } from "lucide-react";
import { useState } from "react";
import { BlockKindSchema, type BlockKind, type Storyboard, type StoryboardBlock, type StoryboardDraft } from "@shared/project-start-types";
import type { ProjectKind } from "@shared/tech-stack-types";
import { FieldLabel, PAPER_INPUT, PaperButton } from "@/components/paper";
import { cn } from "@/lib/utils";
import { addScreen, BLOCK_LABEL, changeScreen, draftOf, draftProblem, MAX_BLOCKS, MAX_SCREENS, MIN_SCREENS, moveScreen, removeScreen } from "./storyboard-model";

/** Phones stand up and sit close together; browser and desktop windows lie down. */
const GRID: Record<ProjectKind, string> = {
  app: "grid-cols-1 min-[480px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4",
  website: "grid-cols-1 md:grid-cols-2",
  software: "grid-cols-1 md:grid-cols-2",
};

export function StoryboardView({ board, kind }: { board: Storyboard; kind: ProjectKind }) {
  return (
    <div className="space-y-6">
      <div className="max-w-[68ch]">
        <h3 className="text-[16px] leading-6 font-semibold text-paper-moss">{board.name}</h3>
        <p className="mt-1 text-[14px] leading-6 text-paper-char">{board.idea}</p>
        {board.fromReferences ? <p className="mt-1 text-[14px] leading-6 text-paper-sage">From your references: {board.fromReferences}</p> : null}
      </div>
      <ol className={cn("grid gap-x-5 gap-y-8", GRID[kind])}>
        {board.screens.map((screen, index) => (
          <li key={index} className="flex min-w-0 flex-col">
            <div className={cn("flex-1 space-y-2 border border-paper-ash bg-paper-cream p-3", kind === "app" ? "min-h-72 rounded-2xl" : "min-h-52 rounded-md")}>
              {screen.blocks.map((block, at) => (
                <Wire key={at} block={block} />
              ))}
            </div>
            <p className="mt-3 text-[14px] leading-5 font-medium text-paper-moss">
              {index + 1}. {screen.name}
            </p>
            <p className="mt-1 text-[13px] leading-5 text-paper-char sm:min-h-10">{screen.purpose}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

const LINE = "h-1.5 rounded-sm bg-paper-mist";

/** One part of a screen as a plain shape with its real words on it. */
function Wire({ block: { kind, label } }: { block: StoryboardBlock }) {
  const words = <span className="block text-[13px] leading-[18px] break-words text-paper-char">{label}</span>;
  switch (kind) {
    case "heading":
      return <p className="text-[15px] leading-5 font-semibold break-words text-paper-moss">{label}</p>;
    case "button":
      return <p className="rounded-md bg-paper-ash px-3 py-1.5 text-center text-[13px] leading-[18px] font-medium break-words text-paper-moss">{label}</p>;
    case "nav":
      return <div className="rounded-sm bg-paper-stone px-2.5 py-1.5">{words}</div>;
    case "image":
    case "canvas":
      return <div className={cn("flex items-center justify-center rounded-sm bg-paper-stone p-3 text-center", kind === "canvas" ? "min-h-28" : "min-h-20")}>{words}</div>;
    case "text":
      return words;
    case "list":
      return (
        <div>
          {words}
          <div className="mt-1.5 space-y-1.5" aria-hidden="true">
            {["w-full", "w-11/12", "w-4/5"].map((width) => (
              <div key={width} className={cn(LINE, width)} />
            ))}
          </div>
        </div>
      );
    case "cards":
      return (
        <div>
          {words}
          <div className="mt-1.5 grid grid-cols-3 gap-1.5" aria-hidden="true">
            {[0, 1, 2].map((card) => (
              <div key={card} className="h-9 rounded-sm bg-paper-stone" />
            ))}
          </div>
        </div>
      );
    case "form":
      return (
        <div>
          {words}
          <div className="mt-1.5 space-y-1.5" aria-hidden="true">
            <div className="h-5 rounded-sm border border-paper-mist" />
            <div className="h-5 rounded-sm border border-paper-mist" />
          </div>
        </div>
      );
    case "table":
      return (
        <div>
          {words}
          <div className="mt-1.5 grid grid-cols-4 gap-1" aria-hidden="true">
            {Array.from({ length: 12 }, (_, cell) => (
              <div key={cell} className={cn("h-2 rounded-sm", cell < 4 ? "bg-paper-ash" : "bg-paper-stone")} />
            ))}
          </div>
        </div>
      );
    case "chart":
      return (
        <div>
          {words}
          <div className="mt-1.5 flex h-12 items-end gap-1.5" aria-hidden="true">
            {["h-1/3", "h-2/3", "h-1/2", "h-full", "h-3/4"].map((height) => (
              <div key={height} className={cn("flex-1 rounded-t-sm bg-paper-mist", height)} />
            ))}
          </div>
        </div>
      );
  }
}

/** Every word and the order of the screens, changed by hand. */
export function StoryboardEditor({ board, pending, error, onSave, onCancel }: { board: Storyboard; pending: boolean; error?: string; onSave: (draft: StoryboardDraft) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(board));
  const [problem, setProblem] = useState<string>();
  const field = cn(PAPER_INPUT, "w-full min-w-0");

  const save = () => {
    const missing = draftProblem(draft);
    setProblem(missing);
    if (!missing) onSave(draft);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-[1fr_2fr]">
        <label className="block">
          <FieldLabel>Storyboard name</FieldLabel>
          <input value={draft.name} maxLength={80} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className={field} />
        </label>
        <label className="block">
          <FieldLabel>Idea</FieldLabel>
          <textarea rows={2} value={draft.idea} maxLength={500} onChange={(event) => setDraft({ ...draft, idea: event.target.value })} className={cn(field, "block resize-y py-2")} />
        </label>
      </div>

      <ol className="space-y-8">
        {draft.screens.map((screen, at) => {
          const label = `Screen ${at + 1}`;
          const setBlocks = (blocks: StoryboardBlock[]) => setDraft(changeScreen(draft, at, { blocks }));
          return (
            <li key={at} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[15px] leading-6 font-semibold text-paper-moss">{label}</h3>
                <div className="flex gap-1">
                  <PaperButton aria-label={`Move ${label} earlier`} disabled={at === 0} onClick={() => setDraft(moveScreen(draft, at, -1))} className="w-10 px-0">
                    <ArrowLeft className="size-4" aria-hidden="true" />
                  </PaperButton>
                  <PaperButton aria-label={`Move ${label} later`} disabled={at === draft.screens.length - 1} onClick={() => setDraft(moveScreen(draft, at, 1))} className="w-10 px-0">
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </PaperButton>
                  <PaperButton aria-label={`Remove ${label}`} disabled={draft.screens.length <= MIN_SCREENS} onClick={() => setDraft(removeScreen(draft, at))}>
                    Remove
                  </PaperButton>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
                <input aria-label={`${label} name`} placeholder="Name" value={screen.name} maxLength={60} onChange={(event) => setDraft(changeScreen(draft, at, { name: event.target.value }))} className={field} />
                <input aria-label={`${label} purpose`} placeholder="What the person does here" value={screen.purpose} maxLength={300} onChange={(event) => setDraft(changeScreen(draft, at, { purpose: event.target.value }))} className={field} />
              </div>
              <ul className="space-y-2">
                {screen.blocks.map((block, index) => (
                  <li key={index} className="flex gap-2">
                    <select
                      aria-label={`${label}, part ${index + 1}: type`}
                      value={block.kind}
                      onChange={(event) => setBlocks(screen.blocks.map((entry, b) => (b === index ? { ...entry, kind: event.target.value as BlockKind } : entry)))}
                      className={cn(PAPER_INPUT, "w-28 shrink-0 cursor-pointer")}
                    >
                      {BlockKindSchema.options.map((kind) => (
                        <option key={kind} value={kind}>
                          {BLOCK_LABEL[kind]}
                        </option>
                      ))}
                    </select>
                    <input aria-label={`${label}, part ${index + 1}: words`} placeholder="What it says or shows" value={block.label} maxLength={160} onChange={(event) => setBlocks(screen.blocks.map((entry, b) => (b === index ? { ...entry, label: event.target.value } : entry)))} className={field} />
                    <PaperButton aria-label={`Remove ${label}, part ${index + 1}`} disabled={screen.blocks.length === 1} onClick={() => setBlocks(screen.blocks.filter((_, b) => b !== index))} className="w-10 shrink-0 px-0">
                      <X className="size-3.5" aria-hidden="true" />
                    </PaperButton>
                  </li>
                ))}
              </ul>
              {screen.blocks.length < MAX_BLOCKS ? (
                <PaperButton onClick={() => setBlocks([...screen.blocks, { kind: "text", label: "" }])}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  Add a part
                </PaperButton>
              ) : null}
            </li>
          );
        })}
      </ol>
      {draft.screens.length < MAX_SCREENS ? (
        <PaperButton variant="ghost" onClick={() => setDraft(addScreen(draft))}>
          <Plus className="size-3.5" aria-hidden="true" />
          Add a screen
        </PaperButton>
      ) : null}

      {problem || error ? (
        <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
          {problem ?? error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PaperButton variant="amber" disabled={pending} onClick={save}>
          {pending ? "Saving…" : "Save changes"}
        </PaperButton>
        <PaperButton onClick={onCancel}>Cancel</PaperButton>
      </div>
    </div>
  );
}
