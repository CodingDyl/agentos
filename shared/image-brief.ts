import { z } from "zod";

/**
 * The guided brief: seven plain questions, assembled into one prompt.
 *
 * The browser shows the assembled prompt as it is typed and the server uses the
 * brief to put back what a rewrite may drop, so both read it from here.
 */

const field = z.string().max(600).optional();

export const ImageBriefSchema = z.object({
  subject: field,
  purpose: field,
  style: field,
  composition: field,
  colour: field,
  details: field,
  constraints: field,
});

export type ImageBrief = z.infer<typeof ImageBriefSchema>;

/** Trimmed, with no closing full stop: the template adds its own. */
function clean(value: string | undefined): string {
  return (value ?? "").trim().replace(/[.\s]+$/, "");
}

/** `[Subject], for [purpose]. Style: … Composition: … Colours: … Details: … Avoid: …` */
export function composeBrief(brief: ImageBrief): string {
  const subject = clean(brief.subject);
  const purpose = clean(brief.purpose);
  const opening = subject && purpose ? `${subject}, for ${purpose}` : subject || (purpose ? `For ${purpose}` : "");

  return [
    opening,
    ...(
      [
        ["Style", brief.style],
        ["Composition", brief.composition],
        ["Colours", brief.colour],
        ["Details", brief.details],
        ["Avoid", brief.constraints],
      ] as const
    ).map(([label, value]) => (clean(value) ? `${label}: ${clean(value)}` : "")),
  ]
    .filter(Boolean)
    .map((part) => `${part}.`)
    .join(" ");
}

/** The hex codes in a piece of text, upper-cased, each once. */
export function hexCodes(text: string | undefined): string[] {
  return [...new Set((text ?? "").match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)?.map((code) => code.toUpperCase()) ?? [])];
}
