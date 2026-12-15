import { ExternalLink, Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { groupStacks, PROJECT_KIND_DETAIL, PROJECT_KIND_LABEL, PROJECT_KINDS, type FoundStack, type ProjectKind, type StackInput, type StackLibrary, type TechStack } from "@shared/tech-stack-types";
import { PageLoader, PaperButton, PaperEmpty, PaperError, PaperNotice, PaperSection, SegmentedControl, Tag } from "@/components/paper";
import { useChangeStacks, useTechStacks } from "@/lib/agentos/tech-stacks";
import { formatRelativeTime } from "@/lib/format";
import { StackForm } from "./stack-form";

/**
 * Operations → Tech stacks: what AgentOS builds each kind of project with.
 *
 * The same library fills the stack menu when a project is created. The search
 * reads news and YouTube and only proposes: a found stack is used nowhere
 * until it is added here.
 */
export function TechStacksTab() {
  const library = useTechStacks();
  const [kind, setKind] = useState<ProjectKind>("app");

  if (library.isPending) return <PageLoader variant="compact" />;
  if (!library.data) return <PaperError headingLevel="h2" title="The tech stacks could not be read" detail={library.error?.message} onRetry={() => void library.refetch()} isRetrying={library.isFetching} />;
  return <Library key={kind} library={library.data} kind={kind} onKind={setKind} />;
}

function Library({ library, kind, onKind }: { library: StackLibrary; kind: ProjectKind; onKind: (kind: ProjectKind) => void }) {
  const change = useChangeStacks();
  const [editing, setEditing] = useState<string>();
  const groups = groupStacks(library.stacks, kind);
  const found = library.found.filter((stack) => stack.kind === kind);
  const elsewhere = PROJECT_KINDS.filter((other) => other !== kind).map((other) => ({ kind: other, count: library.found.filter((stack) => stack.kind === other).length })).filter((entry) => entry.count > 0);
  const running = library.search.status === "running";
  const save = (input: StackInput, id?: string) => change.mutate(id ? { type: "edit", id, stack: input } : { type: "add", stack: input }, { onSuccess: () => setEditing(undefined) });
  const open = (id: string | undefined) => {
    change.reset();
    setEditing(id);
  };
  const form = (stack?: TechStack) => (
    <StackForm
      kind={kind}
      initial={stack && { kind: stack.kind, group: stack.group, name: stack.name, summary: stack.summary, parts: stack.parts }}
      groups={groups.map((group) => group.group)}
      pending={change.isPending}
      error={change.error?.message}
      onSave={(input) => save(input, stack?.id)}
      onCancel={() => open(undefined)}
    />
  );

  return (
    <div className="max-w-[1100px] space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <SegmentedControl label="Project type" value={kind} onChange={onKind} options={PROJECT_KINDS.map((value) => ({ value, label: PROJECT_KIND_LABEL[value] }))} />
          <p className="max-w-[60ch] text-[14px] leading-6 text-paper-char">{PROJECT_KIND_DETAIL[kind]} These are the choices you get when you create one.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <PaperButton variant="ghost" onClick={() => open("new")}>
            <Plus className="size-3.5" aria-hidden="true" />
            Add a stack
          </PaperButton>
          <PaperButton variant="amber" disabled={running || change.isPending} onClick={() => change.mutate({ type: "search" })}>
            <Search className="size-3.5" aria-hidden="true" />
            {running ? "Searching…" : "Find new stacks"}
          </PaperButton>
        </div>
      </div>

      <div aria-live="polite" className="space-y-3 empty:hidden">
        <SearchState library={library} found={found.length} elsewhere={elsewhere} onKind={onKind} />
        {change.error && !editing ? (
          <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
            {change.error.message}
          </p>
        ) : null}
      </div>

      {found.length > 0 ? (
        <PaperSection label="Found for you" count={found.length}>
          <ul className="divide-y divide-paper-mist">
            {found.map((stack) => (
              <StackRow
                key={stack.id}
                stack={stack}
                actions={
                  <>
                    <PaperButton variant="ghost" disabled={change.isPending} aria-label={`Add ${stack.name}`} onClick={() => change.mutate({ type: "keep-found", id: stack.id })}>
                      Add to menu
                    </PaperButton>
                    <PaperButton disabled={change.isPending} aria-label={`Dismiss ${stack.name}`} onClick={() => change.mutate({ type: "dismiss-found", id: stack.id })}>
                      Dismiss
                    </PaperButton>
                  </>
                }
              />
            ))}
          </ul>
        </PaperSection>
      ) : null}

      {editing === "new" ? <PaperSection label={`Add a stack for ${PROJECT_KIND_LABEL[kind]}`}>{form()}</PaperSection> : null}

      {groups.length === 0 ? <PaperEmpty description="There is no stack here yet. Add one, or search for new ones." /> : null}
      {groups.map((group) => (
        <PaperSection key={group.group} label={group.group}>
          <ul className="divide-y divide-paper-mist">
            {group.stacks.map((stack) =>
              editing === stack.id ? (
                <li key={stack.id} className="py-5 first:pt-0 last:pb-0">{form(stack)}</li>
              ) : (
                <StackRow
                  key={stack.id}
                  stack={stack}
                  isDefault={stack.isDefault}
                  actions={
                    <>
                      {stack.isDefault ? null : (
                        <PaperButton disabled={change.isPending} aria-label={`Make ${stack.name} the default`} onClick={() => change.mutate({ type: "default", id: stack.id })}>
                          Make default
                        </PaperButton>
                      )}
                      <PaperButton aria-label={`Edit ${stack.name}`} onClick={() => open(stack.id)}>
                        Edit
                      </PaperButton>
                      {stack.isDefault ? null : <RemoveButton name={stack.name} disabled={change.isPending} onRemove={() => change.mutate({ type: "remove", id: stack.id })} />}
                    </>
                  }
                />
              ),
            )}
          </ul>
        </PaperSection>
      ))}
    </div>
  );
}

function SearchState({ library: { search }, found, elsewhere, onKind }: { library: StackLibrary; found: number; elsewhere: { kind: ProjectKind; count: number }[]; onKind: (kind: ProjectKind) => void }) {
  if (search.status === "running") return <PaperNotice>Reading the news and YouTube. This can take a few minutes. You can leave this page.</PaperNotice>;
  if (search.status === "failed")
    return (
      <p role="alert" className="text-[14px] leading-6 text-paper-flame-deep">
        The last search failed. {search.error}
      </p>
    );
  if (!search.finishedAt) return null;
  return (
    <div className="text-[13px] leading-5 text-paper-sage">
      <p>
        Last search {formatRelativeTime(search.finishedAt)}
        {search.read ? `, ${search.read} articles and videos read` : ""}.{found === 0 && elsewhere.length === 0 ? " Nothing is waiting for you." : ""}
        {search.failedSources.length > 0 ? ` No answer from ${search.failedSources.join(", ")}.` : ""}
      </p>
      {elsewhere.map((entry) => (
        <button key={entry.kind} type="button" onClick={() => onKind(entry.kind)} className="os-focus-ring mr-4 min-h-8 cursor-pointer rounded-md text-paper-blue underline-offset-4 hover:underline">
          {entry.count} found for {PROJECT_KIND_LABEL[entry.kind]}
        </button>
      ))}
    </div>
  );
}

/** Two presses, in place: a removed stack has no undo. */
function RemoveButton({ name, disabled, onRemove }: { name: string; disabled: boolean; onRemove: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <PaperButton variant={sure ? "danger" : "quiet"} disabled={disabled} aria-label={sure ? `Confirm: remove ${name}` : `Remove ${name}`} onBlur={() => setSure(false)} onClick={() => (sure ? onRemove() : setSure(true))}>
      {sure ? "Remove it?" : "Remove"}
    </PaperButton>
  );
}

function StackRow({ stack, isDefault, actions }: { stack: TechStack | FoundStack; isDefault?: boolean; actions: ReactNode }) {
  return (
    <li className="py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <h3 className="flex flex-wrap items-center gap-2 text-[15px] leading-6 font-semibold text-paper-moss">
            {stack.name}
            {isDefault ? <Tag tone="green">Default</Tag> : null}
          </h3>
          <p className="mt-1 max-w-[68ch] text-[14px] leading-6 text-paper-char">{stack.summary}</p>
          {"why" in stack ? (
            <dl className="mt-3 max-w-[68ch] space-y-1 text-[14px] leading-6 text-paper-char">
              <div>
                <dt className="inline font-medium text-paper-moss">Why now: </dt>
                <dd className="inline">{stack.why}</dd>
              </div>
              {stack.caution ? (
                <div>
                  <dt className="inline font-medium text-paper-moss">Be careful: </dt>
                  <dd className="inline">{stack.caution}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1">{actions}</div>
      </div>
      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {stack.parts.map((part, index) => (
          <div key={index} className="min-w-0">
            <dt className="text-[13px] leading-5 text-paper-sage">{part.role}</dt>
            <dd className="text-[14px] leading-5 break-words text-paper-moss">{part.choice}</dd>
          </div>
        ))}
      </dl>
      {stack.links.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1">
          {stack.links.map((link) => (
            <li key={link.url} className="min-w-0 max-w-full">
              <a href={link.url} target="_blank" rel="noreferrer" className="os-focus-ring inline-flex max-w-full items-center gap-1.5 rounded-md py-1 text-[13px] leading-5 text-paper-blue underline-offset-4 hover:underline">
                <span className="truncate">{link.title}</span>
                <ExternalLink className="size-3 shrink-0" aria-label="opens in your browser" />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
