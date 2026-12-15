import { useState, type FormEvent } from "react";
import { PROJECT_KIND_DETAIL, PROJECT_KIND_LABEL, PROJECT_KINDS, type ProjectKind } from "@shared/tech-stack-types";
import { FieldLabel, PAPER_INPUT, PaperButton } from "@/components/paper";
import { ReferencePicker } from "@/features/rebuild/reference-picker";
import { StackMenu } from "@/features/tech-stacks";
import { useNewProject, type CreatedProject } from "@/lib/agentos/project-start";
import { useTechStacks } from "@/lib/agentos/tech-stacks";
import { cn } from "@/lib/utils";

/**
 * A new project: what it is, what it is built with, what is wanted, and the
 * references. One page that opens up as the kind is chosen. Only the name and
 * a sentence are needed; everything can be changed on the Start tab after.
 */
export function NewProjectForm({ onCreated, onCancel }: { onCreated: (project: CreatedProject, name: string) => void; onCancel: () => void }) {
  const library = useTechStacks();
  const create = useNewProject();
  const [kind, setKind] = useState<ProjectKind>();
  const [picked, setPicked] = useState<string>();
  const [name, setName] = useState("");
  const [brief, setBrief] = useState("");
  const [references, setReferences] = useState<string[]>([]);
  const [createFolder, setCreateFolder] = useState(true);

  const stacks = (library.data?.stacks ?? []).filter((stack) => stack.kind === kind);
  const stack = stacks.find((entry) => entry.id === picked) ?? stacks.find((entry) => entry.isDefault) ?? stacks[0];
  const ready = Boolean(kind && stack && name.trim() && brief.trim());

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || !kind || !stack || create.isPending) return;
    create.mutate({ kind, name: name.trim(), brief: brief.trim(), stackId: stack.id, referenceAssetIds: references, createFolder }, { onSuccess: (project) => onCreated(project, name.trim()) });
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 space-y-8 overflow-y-auto px-5 py-5">
        <fieldset>
          <legend className="mb-3 text-[16px] leading-6 font-semibold text-paper-moss">What are you making?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {PROJECT_KINDS.map((value) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer gap-3 rounded-lg border p-4 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-[var(--focus)]",
                  kind === value ? "border-primary bg-paper-stone" : "border-paper-mist hover:bg-paper-linen",
                )}
              >
                <input type="radio" name="project-kind" checked={kind === value} onChange={() => setKind(value)} className="mt-1 size-4 shrink-0 accent-[var(--primary)] outline-none" />
                <span>
                  <span className="block text-[15px] leading-6 font-medium text-paper-moss">{PROJECT_KIND_LABEL[value]}</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-paper-char">{PROJECT_KIND_DETAIL[value]}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind ? (
          <>
            <section aria-label="Tech stack">
              <h3 className="mb-3 text-[16px] leading-6 font-semibold text-paper-moss">What is it built with?</h3>
              {library.isPending ? <p className="text-[14px] leading-6 text-paper-sage">Reading your tech stacks…</p> : null}
              {library.error ? (
                <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
                  {library.error.message}
                </p>
              ) : null}
              <StackMenu name="project-stack" stacks={stacks} kind={kind} value={stack?.id} onChange={setPicked} />
            </section>

            <section aria-label="The project" className="space-y-4">
              <label className="block">
                <FieldLabel>Name</FieldLabel>
                <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} placeholder="Pantry Pilot" className={cn(PAPER_INPUT, "w-full")} />
              </label>
              <label className="block">
                <FieldLabel>What do you want?</FieldLabel>
                <textarea
                  rows={5}
                  value={brief}
                  onChange={(event) => setBrief(event.target.value)}
                  maxLength={8000}
                  placeholder="Say who it is for and what they must be able to do. Write it as you would say it."
                  className={cn(PAPER_INPUT, "block w-full resize-y py-2.5 leading-6")}
                />
              </label>
              <label className="flex min-h-10 cursor-pointer items-center gap-3 text-[14px] leading-5 text-paper-char">
                <input type="checkbox" checked={createFolder} onChange={(event) => setCreateFolder(event.target.checked)} className="os-focus-ring size-4 accent-[var(--primary)]" />
                Make a folder for the code in my projects folder
              </label>
            </section>

            <ReferencePicker value={references} onChange={setReferences} disabled={create.isPending} />
          </>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-paper-mist px-5 py-4">
        {create.error ? (
          <p role="alert" className="mb-1 w-full text-[14px] leading-6 text-paper-flame-deep">
            {create.error.message}
          </p>
        ) : null}
        <PaperButton type="submit" variant="amber" disabled={!ready || create.isPending}>
          {create.isPending ? "Creating…" : "Create project"}
        </PaperButton>
        <PaperButton onClick={onCancel}>Cancel</PaperButton>
        {kind && !ready ? <p className="text-[13px] leading-5 text-paper-sage">Give it a name and say what you want. You can add references later.</p> : null}
      </footer>
    </form>
  );
}
