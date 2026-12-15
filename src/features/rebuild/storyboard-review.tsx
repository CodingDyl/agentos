import { useEffect, useId, useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { STORYBOARD_IDS, type RebuildArtifact, type RebuildRun, type RebuildStage } from "@shared/website-rebuild-types";
import { FieldLabel, PAPER_INPUT, PaperButton, SegmentedControl } from "@/components/paper";
import { useDecideStage } from "@/lib/agentos/rebuilds";
import { cn } from "@/lib/utils";
import { ReviewVerdictGate } from "./review-verdict-gate";
import { needsOverride, revisionVerdict } from "./review-verdict-model";
import { boardLabel, boardTitle, canChoose, groupBoards, type Board } from "./storyboard-choice-model";

/** Said wherever the boards are shown: they are structure sketches, and the look comes later. */
export const SKETCH_NOTE = "These are sketches of the whole site: which pages, what order, what each section is for. They are not the design. Colour, type and imagery come next, in the hero concepts.";

/**
 * The storyboard checkpoint: three boards side by side, each at desktop and
 * phone width. Pick one and approve, or ask for changes with one note for all
 * three (the server keeps no per-board notes).
 */
export function StoryboardReview({ run, stage, images }: { run: RebuildRun; stage: RebuildStage; images: RebuildArtifact[] }) {
  const id = useId();
  const decide = useDecideStage(run.id);
  const [choice, setChoice] = useState<string | undefined>(run.storyboardChoice);
  const [note, setNote] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);
  const [override, setOverride] = useState(false);
  const boards = groupBoards(images);
  const verdict = revisionVerdict(run, stage);
  const held = needsOverride(verdict) && !override;
  const picked = boards.find((board) => board.id === choice);
  const busy = decide.isPending;

  return (
    <div className="mt-4 border-t border-paper-mist pt-4">
      <p className="text-[13px] font-semibold text-paper-moss">Review revision {stage.revision}</p>
      <p className="mt-1 max-w-[75ch] text-[13px] leading-5 text-paper-char">{SKETCH_NOTE}</p>
      {images.length === 0 ? (
        <p role="status" className="mt-3 text-[13px] text-paper-sage">
          This revision has no sketches to look at. Request changes to have them redrawn.
        </p>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-3" role="group" aria-label="Storyboards">
          {boards.map((board) => (
            <BoardCard key={board.id} board={board} selected={choice === board.id} onChoose={() => setChoice(board.id)} onOpen={() => setViewing(board.id)} />
          ))}
        </div>
      )}
      {viewing ? <BoardViewer boards={boards} current={viewing} onCurrent={setViewing} onClose={() => setViewing(null)} chosen={choice} onChoose={setChoice} /> : null}

      <label htmlFor={`${id}-note`} className="mt-3 block">
        <FieldLabel>What should change? (needed to request changes; applies to all three)</FieldLabel>
        <textarea id={`${id}-note`} className={cn(PAPER_INPUT, "min-h-20 w-full max-w-[75ch] py-2")} value={note} maxLength={4000} onChange={(event) => setNote(event.target.value)} />
      </label>
      <ReviewVerdictGate verdict={verdict} override={override} onOverride={setOverride} />
      {decide.error ? (
        <p role="alert" className="mt-2 text-[13px] text-paper-flame-deep">
          {decide.error.message}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <PaperButton
          variant="amber"
          disabled={busy || !picked || !canChoose(picked) || held}
          onClick={() => decide.mutate({ stage: stage.id, revision: stage.revision, decision: "approve", note: note.trim() || undefined, choice, overrideReview: override || undefined })}
        >
          {busy ? "Saving…" : picked ? `Approve ${boardLabel(picked.id)}` : "Choose a storyboard to approve"}
        </PaperButton>
        <PaperButton disabled={busy || !note.trim()} onClick={() => decide.mutate({ stage: stage.id, revision: stage.revision, decision: "request-changes", note: note.trim() }, { onSuccess: () => setNote("") })}>
          Request changes
        </PaperButton>
      </div>
      <p className="mt-2 max-w-[75ch] text-[13px] text-paper-sage">Approving starts the three hero concepts, drawn to follow the board you chose.</p>
    </div>
  );
}

function BoardCard({ board, selected, onChoose, onOpen }: { board: Board; selected: boolean; onChoose: () => void; onOpen: () => void }) {
  const label = boardLabel(board.id);
  const link = "inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold hover:underline";
  return (
    <div className={cn("min-w-0 border p-3", selected ? "border-paper-ash bg-paper-white" : "border-paper-mist")}>
      <span className="flex items-center justify-between gap-2 text-[13px] font-semibold text-paper-moss">
        {boardTitle(board.id)}
        {selected ? <CheckCircle2 className="size-4 text-paper-blue" aria-label="Chosen" /> : null}
      </span>
      {canChoose(board) ? (
        <button type="button" onClick={onOpen} aria-label={`Open ${label} at desktop and phone width`} className="mt-2 block w-full cursor-pointer text-left">
          <Shots board={board} label={label} />
        </button>
      ) : (
        <p className="mt-2 text-[13px] text-paper-sage">No sketch was made for this board.</p>
      )}
      <span className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={onOpen} disabled={!canChoose(board)} className={cn(link, "text-paper-blue disabled:cursor-not-allowed disabled:opacity-50")}>
          Open large
        </button>
        <button type="button" aria-pressed={selected} disabled={!canChoose(board)} onClick={onChoose} className={cn(link, "px-1 disabled:cursor-not-allowed disabled:opacity-50", selected ? "text-paper-moss" : "text-paper-blue")}>
          {selected ? "Chosen" : "Choose this one"}
        </button>
      </span>
    </div>
  );
}

/** A board's desktop sketch beside its phone sketch. The desktop one is cropped to the top so three fit in a row. */
function Shots({ board, label }: { board: Board; label: string }) {
  return (
    <span className="grid grid-cols-[1fr_auto] items-start gap-2">
      <span className="block max-h-72 overflow-hidden border border-paper-mist">
        {board.desktop ? <img src={board.desktop.href} alt={`${label} at desktop width`} className="w-full" loading="lazy" /> : <span className="block p-2 text-[13px] text-paper-sage">No desktop sketch</span>}
      </span>
      {board.mobile ? (
        <span className="block max-h-72 w-16 overflow-hidden border border-paper-mist sm:w-20">
          <img src={board.mobile.href} alt={`${label} at phone width`} className="w-full" loading="lazy" />
        </span>
      ) : null}
    </span>
  );
}

/** One board at full size, desktop beside phone, in a native modal dialog: focus is held and Escape closes it. */
function BoardViewer({ boards, current, onCurrent, onClose, chosen, onChoose }: { boards: Board[]; current: string; onCurrent: (id: string) => void; onClose: () => void; chosen?: string; onChoose: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const board = boards.find((entry) => entry.id === current) ?? boards[0];
  const label = boardLabel(board.id);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(1280px,calc(100vw-32px))] overflow-y-auto border border-paper-mist bg-paper-white p-0 text-paper-char backdrop:bg-black/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-paper-mist px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-[16px] font-semibold text-paper-moss">{boardTitle(board.id)}</h3>
          <SegmentedControl label="Storyboard" value={board.id} onChange={onCurrent} options={STORYBOARD_IDS.map((value) => ({ value, label: value.slice(-1).toUpperCase() }))} />
        </div>
        <div className="flex items-center gap-2">
          <PaperButton variant={chosen === board.id ? "quiet" : "amber"} aria-pressed={chosen === board.id} disabled={!canChoose(board)} onClick={() => onChoose(board.id)}>
            {chosen === board.id ? (
              <>
                <CheckCircle2 className="size-3.5" aria-hidden="true" /> Chosen
              </>
            ) : (
              `Choose ${label}`
            )}
          </PaperButton>
          <button type="button" onClick={onClose} aria-label="Close viewer" className="inline-flex size-11 cursor-pointer items-center justify-center text-paper-char hover:bg-paper-linen">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p className="px-4 pt-3 text-[13px] text-paper-sage">{SKETCH_NOTE}</p>
      <div className="grid gap-5 p-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="grid min-w-0 content-start gap-2">
          <p className="text-[13px] text-paper-sage">Desktop</p>
          {board.desktop ? <img src={board.desktop.href} alt={`${label} at desktop width`} className="w-full border border-paper-mist" /> : <p className="text-[13px] text-paper-sage">No desktop sketch.</p>}
        </div>
        <div className="grid content-start gap-2">
          <p className="text-[13px] text-paper-sage">Phone</p>
          {board.mobile ? <img src={board.mobile.href} alt={`${label} at phone width`} className="w-[220px] max-w-full border border-paper-mist" /> : <p className="text-[13px] text-paper-sage">No phone sketch.</p>}
        </div>
      </div>
    </dialog>
  );
}

/**
 * The storyboard that was approved, with its sketches. `compact` is the small
 * line shown on the hero stage, which is built on it.
 */
export function ChosenStoryboard({ choice, images, compact = false }: { choice: string; images: RebuildArtifact[]; compact?: boolean }) {
  const board = groupBoards(images).find((entry) => entry.id === choice);
  const label = boardLabel(choice);
  if (!board || !canChoose(board)) return compact ? null : <p className="mt-3 text-[13px] text-paper-char">You chose {label}.</p>;
  return (
    <div className="mt-3 flex flex-wrap items-start gap-3">
      <div className="grid grid-cols-[auto_auto] items-start gap-2">
        {board.desktop ? (
          <a href={board.desktop.href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} at desktop width in a new tab`}>
            <img src={board.desktop.href} alt={`${label} at desktop width`} className={cn("w-auto max-w-full border border-paper-mist object-top", compact ? "max-h-24" : "max-h-48")} loading="lazy" />
          </a>
        ) : null}
        {board.mobile ? (
          <a href={board.mobile.href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label} at phone width in a new tab`}>
            <img src={board.mobile.href} alt={`${label} at phone width`} className={cn("w-auto border border-paper-mist", compact ? "max-h-24" : "max-h-48")} loading="lazy" />
          </a>
        ) : null}
      </div>
      <p className="max-w-[48ch] text-[13px] leading-5 text-paper-char">
        {compact ? <>The heroes follow {boardTitle(choice)}, which you chose. </> : <>You chose <span className="font-semibold text-paper-moss">{boardTitle(choice)}</span>. </>}
        {compact ? null : SKETCH_NOTE}
      </p>
    </div>
  );
}
