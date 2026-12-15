import { Folder } from "lucide-react";
import { useState, type FormEvent } from "react";
import { PROJECT_KIND_LABEL } from "@shared/tech-stack-types";
import type { FolderInspection } from "@shared/project-start-types";
import { FieldLabel, PAPER_FOCUS, PAPER_INPUT, PaperButton, PaperNotice } from "@/components/paper";
import { useImportProject, useInspectFolder, useProjectFolders, type CreatedProject } from "@/lib/agentos/project-start";
import { cn } from "@/lib/utils";

/**
 * A project that already exists: pick or type its folder, see what AgentOS
 * read there, and make the workspace. The folder itself is never changed.
 */
export function ImportProjectForm({ onCreated, onOpenWorkspace, onCancel }: { onCreated: (project: CreatedProject, name: string) => void; onOpenWorkspace: (slug: string) => void; onCancel: () => void }) {
  const folders = useProjectFolders();
  const inspect = useInspectFolder();
  const create = useImportProject();
  const [path, setPath] = useState("");
  const [found, setFound] = useState<FolderInspection>();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");

  const look = (folder: string) => {
    if (!folder.trim() || inspect.isPending) return;
    setPath(folder);
    setFound(undefined);
    create.reset();
    inspect.mutate(folder.trim(), {
      onSuccess: (result) => {
        setFound(result);
        setName(result.name);
        setGoal(result.description ?? "");
      },
    });
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!found) return look(path);
    if (found.workspace || !name.trim() || create.isPending) return;
    create.mutate({ path: found.path, name: name.trim(), goal: goal.trim() || undefined }, { onSuccess: (project) => onCreated(project, name.trim()) });
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 space-y-6 overflow-y-auto px-5 py-5">
        <div className="flex items-end gap-2">
          <label className="block min-w-0 flex-1">
            <FieldLabel>Folder</FieldLabel>
            <input
              autoFocus
              value={path}
              onChange={(event) => {
                setPath(event.target.value);
                setFound(undefined);
              }}
              placeholder="~/Developer/my-app"
              className={cn(PAPER_INPUT, "w-full min-w-0 font-mono text-[13px]")}
            />
          </label>
          <PaperButton variant="ghost" className="shrink-0" disabled={!path.trim() || inspect.isPending} onClick={() => look(path)}>
            {inspect.isPending ? "Looking…" : "Look inside"}
          </PaperButton>
        </div>
        {inspect.error ? (
          <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
            {inspect.error.message}
          </p>
        ) : null}

        {found ? (
          <section aria-label="What was found" className="space-y-4">
            <p className="text-[14px] leading-6 text-paper-char">
              {found.kind ? `${PROJECT_KIND_LABEL[found.kind]}. ` : ""}
              {found.tech.length > 0 ? `Built with ${found.tech.join(", ")}. ` : "AgentOS could not tell what it is built with. "}
              {found.isGit ? "It has git history." : "It has no git history yet."}
            </p>
            {found.workspace ? (
              <PaperNotice>
                This folder already has a workspace.{" "}
                <button type="button" onClick={() => onOpenWorkspace(found.workspace!)} className={cn("cursor-pointer rounded-md font-medium text-paper-blue underline-offset-4 hover:underline", PAPER_FOCUS)}>
                  Open {found.workspace}
                </button>
              </PaperNotice>
            ) : (
              <>
                <label className="block">
                  <FieldLabel>Name</FieldLabel>
                  <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} className={cn(PAPER_INPUT, "w-full")} />
                </label>
                <label className="block">
                  <FieldLabel>What is it for? (optional)</FieldLabel>
                  <textarea rows={2} value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={2000} className={cn(PAPER_INPUT, "block w-full resize-y py-2.5 leading-6")} />
                </label>
                <p className="text-[13px] leading-5 text-paper-sage">AgentOS links to the folder. It does not move or change it.</p>
              </>
            )}
          </section>
        ) : (
          <section aria-label="Folders">
            <h3 className="mb-2 text-[14px] leading-5 font-medium text-paper-moss">Or pick one from your projects folder</h3>
            {folders.isPending ? <p className="text-[14px] leading-6 text-paper-sage">Reading folders…</p> : null}
            {folders.error || folders.data?.problem ? <p className="text-[14px] leading-6 text-paper-char">{folders.error?.message ?? folders.data?.problem}</p> : null}
            {folders.data && !folders.data.problem && folders.data.folders.length === 0 ? <p className="text-[14px] leading-6 text-paper-sage">Every folder there already has a workspace, or there are none.</p> : null}
            <ul className="max-h-72 overflow-y-auto">
              {folders.data?.folders.map((folder) => (
                <li key={folder.path}>
                  <button type="button" disabled={inspect.isPending} onClick={() => look(folder.path)} className={cn("flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-left text-[14px] text-paper-moss transition-colors duration-150 hover:bg-paper-linen", PAPER_FOCUS)}>
                    <Folder className="size-4 shrink-0 text-paper-sage" strokeWidth={1.75} aria-hidden="true" />
                    <span className="truncate">{folder.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-paper-mist px-5 py-4">
        {create.error ? (
          <p role="alert" className="mb-1 w-full text-[14px] leading-6 text-paper-flame-deep">
            {create.error.message}
          </p>
        ) : null}
        <PaperButton type="submit" variant="amber" disabled={!found || Boolean(found.workspace) || !name.trim() || create.isPending}>
          {create.isPending ? "Importing…" : "Import project"}
        </PaperButton>
        <PaperButton onClick={onCancel}>Cancel</PaperButton>
      </footer>
    </form>
  );
}
