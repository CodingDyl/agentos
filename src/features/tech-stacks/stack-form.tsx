import { Plus, X } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { PROJECT_KIND_LABEL, StackInputSchema, type ProjectKind, type StackInput } from "@shared/tech-stack-types";
import { FieldLabel, PAPER_INPUT, PaperButton } from "@/components/paper";
import { cn } from "@/lib/utils";

const blank = (kind: ProjectKind): StackInput => ({ kind, group: "", name: "", summary: "", parts: [{ role: "Framework", choice: "" }] });

/** Writes a stack by hand, or changes one. The kind is the page's, not a field: a stack never moves between kinds. */
export function StackForm({ kind, initial, groups, pending, error, onSave, onCancel }: { kind: ProjectKind; initial?: StackInput; groups: readonly string[]; pending: boolean; error?: string; onSave: (stack: StackInput) => void; onCancel: () => void }) {
  const id = useId();
  const [draft, setDraft] = useState<StackInput>(() => initial ?? blank(kind));
  const [problem, setProblem] = useState<string>();
  const set = (patch: Partial<StackInput>) => setDraft((current) => ({ ...current, ...patch }));
  const setPart = (at: number, patch: Partial<StackInput["parts"][number]>) => set({ parts: draft.parts.map((part, index) => (index === at ? { ...part, ...patch } : part)) });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const { group, name, summary, parts } = draft;
    const parsed = StackInputSchema.safeParse({ kind, group, name, summary, parts: parts.filter((part) => part.role.trim() || part.choice.trim()) });
    if (!parsed.success) {
      setProblem("Fill in the name, the group, the summary, and both sides of each tool.");
      return;
    }
    setProblem(undefined);
    onSave(parsed.data);
  };

  return (
    <form onSubmit={submit} aria-label={initial ? `Edit ${initial.name}` : `Add a ${PROJECT_KIND_LABEL[kind].toLowerCase()} stack`} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <FieldLabel>Name</FieldLabel>
          <input autoFocus value={draft.name} onChange={(event) => set({ name: event.target.value })} maxLength={80} placeholder="Expo + Supabase" className={cn(PAPER_INPUT, "w-full")} />
        </label>
        <label className="block">
          <FieldLabel>Group</FieldLabel>
          <input value={draft.group} onChange={(event) => set({ group: event.target.value })} maxLength={60} list={`${id}-groups`} placeholder="Both phones, one codebase" className={cn(PAPER_INPUT, "w-full")} />
          <datalist id={`${id}-groups`}>
            {groups.map((group) => (
              <option key={group} value={group} />
            ))}
          </datalist>
        </label>
      </div>
      <label className="block">
        <FieldLabel>When to use it</FieldLabel>
        <textarea rows={2} value={draft.summary} onChange={(event) => set({ summary: event.target.value })} maxLength={400} className={cn(PAPER_INPUT, "block w-full resize-y py-2.5")} />
      </label>
      <fieldset>
        <legend>
          <FieldLabel>Tools</FieldLabel>
        </legend>
        <ul className="space-y-2">
          {draft.parts.map((part, index) => (
            <li key={index} className="flex items-center gap-2">
              <input aria-label={`Job of tool ${index + 1}`} value={part.role} onChange={(event) => setPart(index, { role: event.target.value })} maxLength={40} placeholder="Database" className={cn(PAPER_INPUT, "w-28 shrink-0 sm:w-40")} />
              <input aria-label={`Tool ${index + 1}`} value={part.choice} onChange={(event) => setPart(index, { choice: event.target.value })} maxLength={120} placeholder="Supabase Postgres" className={cn(PAPER_INPUT, "w-full min-w-0")} />
              <PaperButton aria-label={`Remove tool ${index + 1}`} disabled={draft.parts.length === 1} onClick={() => set({ parts: draft.parts.filter((_, at) => at !== index) })} className="w-10 shrink-0 px-0">
                <X className="size-3.5" aria-hidden="true" />
              </PaperButton>
            </li>
          ))}
        </ul>
        {draft.parts.length < 16 ? (
          <PaperButton className="mt-2" onClick={() => set({ parts: [...draft.parts, { role: "", choice: "" }] })}>
            <Plus className="size-3.5" aria-hidden="true" />
            Add a tool
          </PaperButton>
        ) : null}
      </fieldset>
      {problem || error ? (
        <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
          {problem ?? error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PaperButton type="submit" variant="ghost" disabled={pending}>
          {pending ? "Saving…" : "Save stack"}
        </PaperButton>
        <PaperButton onClick={onCancel}>Cancel</PaperButton>
      </div>
    </form>
  );
}
