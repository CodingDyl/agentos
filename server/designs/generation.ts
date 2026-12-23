import crypto from "node:crypto";
import type {
  DesignGeneration,
  DesignGenerationRequest,
  GeneratedDesign,
} from "../../shared/design-generation-types";
import { recordActivity } from "../activity/ui-events";
import { authorize } from "../connectors/policy";
import { sendToHermes } from "../hermes/client";
import { createAsset } from "./library";
import { finishImage } from "./convert";
import { listModels, modelParams } from "./higgsfield";
import { extensionFor, isVideoName, storeImage, storeVideo } from "./media";
import { projectContext, resolveReferences } from "./review-context";
import { createGenerationId, saveGeneration } from "./generation-store";
import { refuseShape, renderFlags } from "./render-flags";
import { generationCapability, generationModel, render } from "./renderer";
import { planConcepts, wantsConcepts, withFixedRules, type Concept } from "./variations";

/**
 * Turning intent into concepts.
 *
 * The whole point of putting this behind Hermes rather than wiring a prompt box
 * straight to an image model: the operator says what they want in their own
 * words, Hermes turns that into a prompt informed by what the project actually
 * is, and the renderer draws it. A prompt box alone would make the Designs page
 * a worse version of the tool it is imitating; this makes it part of AgentOS.
 *
 * Everything that comes back is saved into the library as a `generated` asset
 * carrying the prompt and its parent references. A concept whose provenance is
 * lost is just a picture.
 */

/** Enough of a picture to be worth keeping. Anything smaller is an error page. */
const MIN_IMAGE_BYTES = 1_024;

/** A simple mark is a very small file, so an SVG is judged by what it contains. */
function isPlausibleSvg(data: Buffer): boolean {
  return /<svg[\s>]/i.test(data.toString("utf8", 0, 4096));
}

/** A ceiling on one downloaded image. */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/** And on one downloaded video. */
const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

const DOWNLOAD_TIMEOUT_MS = 60_000;
const VIDEO_DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

/** Whether a Higgsfield job type renders video, from the model catalogue. */
async function modelKind(model: string): Promise<"image" | "video"> {
  const models = await listModels().catch(() => []);
  return models.find((entry) => entry.id === model)?.kind === "video" ? "video" : "image";
}

/**
 * The fixed rule for enhancing someone's own photos. It is not configurable:
 * a sample that shows a pool the guesthouse does not have is a false promise.
 */
export const ENHANCE_ONLY_RULE =
  "Enhance, don't invent: improve lighting, colour, sharpness and composition of the supplied photo only. Do not add, remove or change any object, person, furniture, view, building or feature. It must show exactly what is really there.";

/** Server-side options that the browser-facing request schema does not carry. */
export interface GenerateOptions {
  /** Apply the fixed enhance-only rule to the rendered prompt. */
  enhanceOnly?: boolean;
  /** Library tags for every saved result. */
  tags?: string[];
}

/**
 * Asks Hermes to write the prompt.
 *
 * It is given the project and what the operator asked for, and nothing else —
 * the same scoping rule the visual review follows. A refusal or a failure is
 * not fatal: the operator's own words are used instead, and the record says
 * which of the two was rendered.
 */
export async function refinePrompt(
  request: DesignGenerationRequest,
  options: GenerateOptions = {},
): Promise<{ prompt: string; by: "operator" | "hermes" }> {
  const enhanceOnly = options.enhanceOnly === true;

  // The rule is part of the prompt that is rendered, not only of what Hermes is
  // told: a refusal, a timeout or an over-long reply must not let the photo go
  // to the model without it.
  const withRule = (prompt: string) =>
    enhanceOnly && !prompt.includes(ENHANCE_ONLY_RULE) ? `${prompt}\n\n${ENHANCE_ONLY_RULE}` : prompt;

  if (!request.refinePrompt || (!request.project && !enhanceOnly)) {
    return { prompt: withRule(request.prompt), by: "operator" };
  }

  const context = request.project
    ? await projectContext(request.project).catch(() => "")
    : "";

  const instruction = [
    "Write a single image-generation prompt.",
    "",
    request.project ? `Project: ${request.project}\n` : "",
    "What the operator asked for:",
    request.prompt,
    "",
    context ? `Project context:\n\n${context}\n` : "",
    "Turn this into one concise visual prompt for an image model. Describe",
    "layout, mood, colour and typography in visual terms. Do not invent",
    "product features the project has not asked for.",
    ...(enhanceOnly ? ["", "A fixed rule applies and must be kept:", ENHANCE_ONLY_RULE] : []),
    "",
    "Reply with the prompt itself and nothing else: no preamble, no quotes,",
    "no explanation.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const reply = (
      await sendToHermes(instruction, {
        operation: "image-generation",
        project: request.project,
      })
    ).trim();

    // A model that answers a request for one line with three paragraphs has
    // not written a prompt. The operator's own words are better than that.
    if (reply.length === 0 || reply.length > 1_200) {
      return { prompt: withRule(request.prompt), by: "operator" };
    }

    return { prompt: withRule(reply), by: "hermes" };
  } catch {
    return { prompt: withRule(request.prompt), by: "operator" };
  }
}

/**
 * Fetches one rendered image into the library.
 *
 * The URL comes from the renderer's own response, never from the browser, and
 * anything that is not plausibly an image is refused rather than stored — an
 * expired link returns an error page, and an error page saved as a concept is
 * a broken tile nobody can explain later.
 */
async function saveRendered(
  url: string,
  request: DesignGenerationRequest,
  { prompt, idea }: Concept,
  referenceAssetIds: string[],
  generationId: string,
  tags: string[] = [],
): Promise<{ design: GeneratedDesign; note?: string } | undefined> {
  const controller = new AbortController();
  const expectsVideo = /\.(mp4|webm|mov)(\?|$)/i.test(url);
  const timer = setTimeout(
    () => controller.abort(),
    expectsVideo ? VIDEO_DOWNLOAD_TIMEOUT_MS : DOWNLOAD_TIMEOUT_MS,
  );

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return undefined;

    const contentType = response.headers.get("content-type") ?? "";
    // Storage buckets often serve a render as `application/octet-stream`, so
    // a video URL's own extension is trusted when the header says nothing.
    const rendered =
      extensionFor(contentType) ??
      (expectsVideo ? `.${/\.(mp4|webm|mov)(\?|$)/i.exec(url)![1].toLowerCase()}` : undefined) ??
      (/\.svg(\?|$)/i.test(url) ? ".svg" : undefined);

    if (!rendered) return undefined;

    const video = isVideoName(rendered);
    const original = Buffer.from(await response.arrayBuffer());

    if (
      (rendered === ".svg" ? !isPlausibleSvg(original) : original.byteLength < MIN_IMAGE_BYTES) ||
      original.byteLength > (video ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)
    ) {
      return undefined;
    }

    const { data, extension, note } = video
      ? { data: original, extension: rendered, note: undefined }
      : await finishImage(original, rendered, request);

    const id = crypto.randomUUID();
    const stored = video
      ? await storeVideo(id, extension, data)
      : await storeImage(id, extension, data);

    const asset = await createAsset({
      id,
      // Named for a person scanning a grid, not for a filesystem.
      filename: `${(idea ? `${idea} ${request.prompt}` : prompt).slice(0, 48).replace(/\s+/g, "-").toLowerCase()}${extension}`,
      storedName: stored.storedName,
      hasThumbnail: stored.hasThumbnail,
      dimensions: stored.dimensions,
      type: "generated",
      project: request.project,
      product: request.product,
      tags,
      prompt,
      mediaType: video ? "video" : "image",
      durationSec: (stored as { durationSec?: number }).durationSec,
      // Provenance travels with the picture: which renderer, which model,
      // which references, and which run it belonged to. A concept whose
      // provenance is lost is just a picture.
      source: "higgsfield",
      provider: "higgsfield",
      model: request.model?.trim() || generationModel(),
      generationId,
      referenceAssetIds,
    });

    return {
      design: {
        assetId: asset.id,
        prompt,
        idea,
        project: request.project,
        referenceAssetIds,
        createdAt: asset.createdAt,
      },
      note,
    };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs one generation, start to finish.
 *
 * Variations are rendered one after another rather than at once: each is a
 * separate paid job, and a failure on the second should not leave the operator
 * wondering whether the first was charged for.
 */
export async function generate(
  request: DesignGenerationRequest,
  options: GenerateOptions = {},
): Promise<DesignGeneration> {
  const capability = await generationCapability();
  const model = request.model?.trim() || generationModel();
  const refusal = capability.available
    ? refuseShape(model, request, request.referenceAssetIds?.length ?? 0)
    : capability.reason;
  const blocked = !capability.available || refusal !== undefined;

  const generation: DesignGeneration = {
    id: createGenerationId(),
    status: blocked ? "failed" : "generating",
    request,
    results: [],
    createdAt: new Date().toISOString(),
    error: refusal,
  };

  if (blocked) {
    generation.completedAt = new Date().toISOString();
    await saveGeneration(generation);
    return generation;
  }

  authorize("higgsfield.generate", {
    initiator: "person",
    detail: `${request.count} concept${request.count === 1 ? "" : "s"}${request.project ? ` for ${request.project}` : ""}`,
  });

  // Ids in, paths out. The browser never names a file.
  const { references } = await resolveReferences(request.referenceAssetIds ?? []);
  const referencePaths = references.map((reference) => reference.path);
  const referenceAssetIds = references.map((reference) => reference.assetId);

  const kind = await modelKind(model);
  const shaped = request.size !== undefined || request.fileType !== undefined;
  const params = shaped ? await modelParams(model) : undefined;
  // A video keeps the shape and nothing else: it is not resized or converted.
  const shape = kind === "video" ? { size: request.size } : request;
  const flags = shaped ? renderFlags(model, shape, params) : [];
  const drawn = {
    aspect: flags.includes("--aspect_ratio") ? flags[flags.indexOf("--aspect_ratio") + 1] : undefined,
    transparent: flags.includes("--background"),
  };

  // Each variation gets a prompt of its own, or they all come back the same.
  const planned = wantsConcepts(request) ? await planConcepts(request) : undefined;
  const single = planned ? undefined : await refinePrompt(request, options);
  const by = planned?.by ?? single?.by ?? "operator";
  const concepts: Concept[] = (
    planned?.concepts ?? Array.from({ length: request.count }, () => ({ prompt: single?.prompt ?? request.prompt }))
  ).map((concept) => ({ ...concept, prompt: withFixedRules(concept.prompt, request, drawn) }));
  const prompt = concepts[0].prompt;

  // Several prompts are kept on their own results; one is kept here.
  generation.finalPrompt = planned && concepts.length > 1 ? undefined : prompt;
  generation.promptBy = by;

  await saveGeneration(generation);

  const failures: string[] = [];
  const notes = new Set<string>();

  for (const concept of concepts) {
    try {
      const { urls } = await render({
        prompt: concept.prompt,
        aspectRatio: request.size ? undefined : request.aspectRatio,
        flags,
        referencePaths,
        model: request.model,
        kind,
      });

      if (urls.length === 0) {
        failures.push(
          `The renderer finished without returning ${kind === "video" ? "a video" : "an image"} URL this system could find.`,
        );
        continue;
      }

      for (const url of urls) {
        const saved = await saveRendered(
          url,
          request,
          concept,
          referenceAssetIds,
          generation.id,
          options.tags,
        );

        if (saved) {
          generation.results.push(saved.design);
          if (saved.note) notes.add(saved.note);
        } else {
          failures.push(`The ${kind} was made, but it could not be downloaded and saved. It is still in your Higgsfield history.`);
        }
      }
    } catch (error) {
      failures.push(
        error instanceof Error ? error.message : "The renderer failed.",
      );

      // A plan or session failure will not fix itself on the next variation,
      // and each attempt is a paid job. One is enough to learn that.
      break;
    }

    // Saved as it goes, so a long run is visible rather than appearing only at
    // the end — and a crash midway still leaves what was already made.
    await saveGeneration(generation);
  }

  generation.status = generation.results.length > 0 ? "completed" : "failed";
  generation.completedAt = new Date().toISOString();

  if (generation.results.length === 0) {
    generation.error = failures[0] ?? "Nothing was generated.";
  } else if (failures.length > 0) {
    // Partial success is still success, but not silently.
    generation.error = `Some variations failed: ${failures[0]}`;
  } else if (notes.size > 0) {
    generation.error = [...notes].join(" ");
  }

  await saveGeneration(generation);

  await recordActivity({
    type: "design.generated",
    description:
      generation.results.length > 0
        ? `${generation.results.length} concept${generation.results.length === 1 ? "" : "s"} generated: ${prompt.slice(0, 80)}`
        : `Generation failed: ${generation.error}`,
    project: request.project,
    metadata: {
      generationId: generation.id,
      results: generation.results.length,
      promptBy: by,
      references: referenceAssetIds.length,
    },
  });

  return generation;
}
