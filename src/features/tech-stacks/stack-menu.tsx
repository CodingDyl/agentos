import { groupStacks, type ProjectKind, type TechStack } from "@shared/tech-stack-types";
import { Tag } from "@/components/paper";
import { cn } from "@/lib/utils";

/** One kind's stacks, grouped, to pick one from. Real radios, so the arrow keys work. */
export function StackMenu({ stacks, kind, value, onChange, name }: { stacks: readonly TechStack[]; kind: ProjectKind; value?: string; onChange: (id: string) => void; name: string }) {
  return (
    <div className="space-y-4">
      {groupStacks(stacks, kind).map((group) => (
        <fieldset key={group.group} className="min-w-0">
          <legend className="mb-1.5 text-[13px] leading-5 text-paper-sage">{group.group}</legend>
          <div className="space-y-1">
            {group.stacks.map((stack) => (
              <label
                key={stack.id}
                className={cn(
                  "flex min-h-11 cursor-pointer gap-3 rounded-md px-3 py-2.5 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-[var(--focus)]",
                  value === stack.id ? "bg-paper-stone" : "hover:bg-paper-linen",
                )}
              >
                <input type="radio" name={name} checked={value === stack.id} onChange={() => onChange(stack.id)} className="mt-1 size-4 shrink-0 accent-[var(--primary)] outline-none" />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-[14px] leading-6 font-medium text-paper-moss">
                    {stack.name}
                    {stack.isDefault ? <Tag tone="green">Default</Tag> : null}
                  </span>
                  <span className="block text-[13px] leading-5 text-paper-char">{stack.summary}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
