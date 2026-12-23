import { useId } from "react";
import { composeBrief, type ImageBrief } from "@shared/image-brief";
import { FieldLabel, PAPER_FOCUS, PAPER_INPUT } from "@/components/paper";
import { cn } from "@/lib/utils";

/**
 * The guided way to write a prompt: one question at a time, each with what a
 * good answer looks like. The assembled prompt stays in view, so the form
 * teaches the shape of a prompt instead of hiding it.
 */

interface BriefField {
  key: keyof ImageBrief;
  label: string;
  hint: string;
  placeholder: string;
  /** Common answers, added with a click. */
  suggestions?: readonly string[];
  wide?: boolean;
}

const FIELDS: readonly BriefField[] = [
  {
    key: "subject",
    label: "Subject",
    hint: "Say exactly what is in the image.",
    placeholder: "A football whistle on a folded match programme",
    wide: true,
  },
  {
    key: "purpose",
    label: "Purpose and format",
    hint: "Say what it is for and its shape. The size you choose below is added for you.",
    placeholder: "app icon, square, centred, works at small sizes",
    wide: true,
  },
  {
    key: "style",
    label: "Style",
    hint: "Name the medium and the era.",
    placeholder: "1970s matchday programme",
    suggestions: ["flat vector", "risograph print", "studio product photo", "line illustration"],
  },
  {
    key: "composition",
    label: "Composition",
    hint: "Give the framing, the empty space, and where text goes.",
    placeholder: "Overhead shot, subject left, space for a headline on the right",
    suggestions: ["centred", "close-up", "overhead shot", "wide empty space"],
  },
  {
    key: "colour",
    label: "Colour and light",
    hint: "List hex codes and how much of each. Add lighting and mood.",
    placeholder: "#0B3D2E 70%, #F4C430 20%, #FFFFFF 10%, soft morning light",
    suggestions: ["soft daylight", "hard studio light", "warm mood", "high contrast"],
  },
  {
    key: "details",
    label: "Details and texture",
    hint: "Add grain, line weight and edges.",
    placeholder: "Paper grain, 2px lines, sharp edges",
    suggestions: ["paper grain", "halftone dots", "thick lines", "sharp edges"],
  },
  {
    key: "constraints",
    label: "Leave out",
    hint: "Say what must not appear. This rule is kept in every variation.",
    placeholder: "no text, no gradients",
    suggestions: ["no text", "no gradients", "no 3D", "no extra objects"],
    wide: true,
  },
];

/** Adds a suggestion to an answer, or takes it out again. */
function toggleSuggestion(value: string, suggestion: string): string {
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  return (parts.includes(suggestion) ? parts.filter((part) => part !== suggestion) : [...parts, suggestion]).join(", ");
}

export function BriefForm({ brief, onChange }: { brief: ImageBrief; onChange: (brief: ImageBrief) => void }) {
  const id = useId();
  const assembled = composeBrief(brief);

  return (
    <div>
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
        {FIELDS.map((field) => {
          const value = brief[field.key] ?? "";
          const chosen = value.split(",").map((part) => part.trim());

          return (
            <div key={field.key} className={cn("min-w-0", field.wide && "md:col-span-2")}>
              <label htmlFor={`${id}-${field.key}`}>
                <FieldLabel>{field.label}</FieldLabel>
              </label>
              <input
                id={`${id}-${field.key}`}
                aria-describedby={`${id}-${field.key}-hint`}
                value={value}
                maxLength={600}
                onChange={(event) => onChange({ ...brief, [field.key]: event.target.value })}
                placeholder={field.placeholder}
                className={cn(PAPER_INPUT, "w-full")}
              />
              <p id={`${id}-${field.key}-hint`} className="mt-1.5 text-[13px] leading-5 text-paper-sage">
                {field.hint}
              </p>
              {field.suggestions ? (
                <div role="group" aria-label={`${field.label} suggestions`} className="mt-2 flex flex-wrap gap-1.5">
                  {field.suggestions.map((suggestion) => {
                    const on = chosen.includes(suggestion);
                    return (
                      <button
                        key={suggestion}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange({ ...brief, [field.key]: toggleSuggestion(value, suggestion) })}
                        className={cn(
                          "inline-flex min-h-8 cursor-pointer items-center rounded-md border px-2.5 text-[13px] transition-colors duration-150",
                          PAPER_FOCUS,
                          on
                            ? "border-paper-ash bg-selected text-paper-moss"
                            : "border-paper-mist text-paper-char hover:bg-paper-linen hover:text-paper-moss",
                        )}
                      >
                        {suggestion}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-5 border-t border-paper-mist pt-4">
        <h3 className="text-[13px] font-medium text-paper-char">Your prompt</h3>
        <p className="mt-1.5 max-w-[70ch] text-[14px] leading-6 break-words text-paper-moss">
          {assembled || <span className="text-paper-sage">Start with the subject. Your prompt is put together here.</span>}
        </p>
      </div>
    </div>
  );
}
