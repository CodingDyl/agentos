import { z } from "zod";
import { findFormat, needsCrop } from "../../shared/creative-formats";
import type { DesignGenerationRequest, Freedom } from "../../shared/design-generation-types";
import { hexCodes } from "../../shared/image-brief";
import { sendToHermes } from "../hermes/client";
import { projectContext } from "./review-context";

/**
 * One prompt per variation.
 *
 * An image model given the same prompt four times draws the same design four
 * times. So the ideas are separated before anything is drawn: Hermes writes a
 * prompt for each, and when it cannot, a fixed direction is added to the
 * operator's own words.
 */

export interface Concept {
  /** A few words naming the idea. Absent when there is only the one. */
  idea?: string;
  prompt: string;
}

/** Used when Hermes is off or fails. One per variation, in order. */
const DIRECTIONS: Record<Freedom, readonly { idea: string; direction: string }[]> = {
  close: [
    { idea: "As written", direction: "" },
    { idea: "Closer framing", direction: "Keep the same idea and style. Frame the subject closer and larger." },
    { idea: "More space", direction: "Keep the same idea and style. Make the subject smaller with more empty space around it." },
    { idea: "New arrangement", direction: "Keep the same idea and style. Arrange the elements differently, off centre." },
  ],
  distinct: [
    { idea: "Literal", direction: "Show the subject directly and plainly, as one clear focal point." },
    { idea: "Symbol", direction: "Reduce the subject to one simple symbol made from a few bold shapes." },
    { idea: "Metaphor", direction: "Do not show the subject literally. Express it through a clever visual metaphor." },
    { idea: "Pattern", direction: "Build the design from repetition and rhythm: the subject becomes a pattern or a structure." },
  ],
  free: [
    { idea: "Unexpected scale", direction: "Choose your own style and colours. Surprise with an extreme change of scale or viewpoint." },
    { idea: "Another era", direction: "Choose your own colours. Use the visual language of a design era that nobody would expect here." },
    { idea: "Abstract", direction: "Choose your own style and colours. Go almost abstract: shape, tension and colour carry the idea." },
    { idea: "Handmade", direction: "Choose your own style and colours. Make it look made by hand, with a physical material or process." },
  ],
};

const RULES: Record<Freedom, string> = {
  close:
    "Every prompt keeps the same idea, style and colours. Change only the framing, arrangement or emphasis.",
  distinct:
    "Every prompt must be a clearly different idea: another concept, metaphor or composition, not the same picture with small changes. Keep the style and colours the operator asked for.",
  free:
    "You have creative freedom. Keep only the subject, the purpose and anything the operator said to avoid. Choose the style, composition, colours and details yourself, and make every prompt a bold and very different idea.",
};

const ConceptsSchema = z.array(z.object({ title: z.string().trim().min(1).max(80), prompt: z.string().trim().min(1).max(2_000) }));

/** The concepts in Hermes' reply. An unreadable reply is no concepts. */
export function readConcepts(reply: string): Concept[] {
  const start = reply.indexOf("[");
  const end = reply.lastIndexOf("]");
  if (start === -1 || end <= start) return [];

  try {
    const parsed = ConceptsSchema.safeParse(JSON.parse(reply.slice(start, end + 1)));
    if (!parsed.success) return [];

    const seen = new Set<string>();
    return parsed.data.flatMap(({ title, prompt }) => {
      const key = prompt.toLowerCase();
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ idea: title, prompt }];
    });
  } catch {
    return [];
  }
}

function fallback(request: DesignGenerationRequest, freedom: Freedom, index: number): Concept {
  const { idea, direction } = DIRECTIONS[freedom][index % DIRECTIONS[freedom].length];
  return { idea, prompt: direction ? `${request.prompt}\n\nDirection for this version: ${direction}` : request.prompt };
}

/** Whether this request wants prompts of its own per variation. */
export function wantsConcepts(request: DesignGenerationRequest): boolean {
  return request.freedom !== undefined && (request.count > 1 || request.freedom === "free");
}

export async function planConcepts(
  request: DesignGenerationRequest,
  ask: typeof sendToHermes = sendToHermes,
): Promise<{ concepts: Concept[]; by: "operator" | "hermes" }> {
  const freedom = request.freedom ?? "distinct";
  const fallbacks = Array.from({ length: request.count }, (_, index) => fallback(request, freedom, index));
  if (!request.refinePrompt) return { concepts: fallbacks, by: "operator" };

  const context = request.project ? await projectContext(request.project).catch(() => "") : "";
  const guidance = findFormat(request.format)?.guidance;

  const instruction = [
    `Write ${request.count} image-generation prompt${request.count === 1 ? "" : "s"} for one request.`,
    request.project ? `Project: ${request.project}` : "",
    `What the operator asked for:\n${request.prompt}`,
    guidance ? `The image is ${guidance}.` : "",
    context ? `Project context:\n\n${context}` : "",
    RULES[freedom],
    "Each prompt must stand alone: name the subject, style, composition, colours and details in visual terms. Do not invent product features. Keep each under 150 words.",
    `Reply with a JSON array of exactly ${request.count} objects and nothing else: [{"title": "two to four words naming the idea", "prompt": "the full prompt"}]`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const written = await ask(instruction, { operation: "image-generation", project: request.project })
    .then(readConcepts)
    .catch(() => []);

  // Too few is filled in rather than thrown away: the ones that came are good.
  return {
    concepts: fallbacks.map((concept, index) => written[index] ?? concept),
    by: written.length > 0 ? "hermes" : "operator",
  };
}

/**
 * Adds what must be true whoever wrote the prompt: the use, the crop, the exact
 * colours and the avoid list. A rewrite is allowed to improve the words, not to
 * lose a rule.
 */
export function withFixedRules(
  prompt: string,
  request: DesignGenerationRequest,
  /** The shape the model will really draw, and whether it can leave out a background. */
  drawn: { aspect?: string; transparent?: boolean },
): string {
  const lines: string[] = [];
  const guidance = findFormat(request.format)?.guidance;
  const { brief, size } = request;

  if (guidance) lines.push(`Format: ${guidance}.`);
  // An SVG is kept whole, so nothing is cropped from it.
  if (size && request.fileType !== "svg" && needsCrop(size, drawn.aspect)) {
    lines.push(
      `The image will be cropped from its centre to ${size.width} by ${size.height} pixels. Keep everything important inside that central area.`,
    );
  }
  if (drawn.transparent) lines.push("Isolated on a transparent background.");
  if (request.freedom !== "free") {
    const missing = hexCodes(brief?.colour).filter((code) => !prompt.toUpperCase().includes(code));
    if (missing.length > 0) lines.push(`Colours: ${brief?.colour?.trim()}`);
  }
  const avoid = brief?.constraints?.trim();
  if (avoid && !prompt.toLowerCase().includes(avoid.toLowerCase())) lines.push(`Avoid: ${avoid}`);

  return [prompt, ...lines].join("\n");
}
