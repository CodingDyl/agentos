import {
  nearestAspect,
  VECTOR_MODELS,
  type FileType,
  type ImageSize,
  type ModelParams,
} from "../../shared/creative-formats";

/**
 * The size and file part of a request, as Higgsfield flags.
 *
 * Built from what the model says it accepts, because the CLI refuses a whole
 * job over one unknown flag. Pricing uses the same list, so the price shown is
 * the price of the job that runs.
 */

export interface RenderShape {
  size?: ImageSize;
  fileType?: FileType;
  transparent?: boolean;
}

const VECTOR_FLAGS: Record<keyof typeof VECTOR_MODELS, readonly string[]> = {
  gpt_image_2_6: ["--output_format", "svg"],
  recraft_v4_1: ["--model_type", "vector"],
  ideogram_vector: ["--operation", "generate"],
};

/** The smallest resolution that does not have to be enlarged afterwards. */
function resolutionFor(size: ImageSize, resolutions: readonly string[]): string | undefined {
  const offered = resolutions
    .filter((entry) => /^\d+k$/i.test(entry))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
  const longest = Math.max(size.width, size.height);
  return offered.find((entry) => Number.parseInt(entry, 10) * 1024 >= longest) ?? offered.at(-1);
}

export function renderFlags(model: string, shape: RenderShape, params: ModelParams | undefined): string[] {
  const vector = shape.fileType === "svg";
  const flags: string[] = [];

  const aspect = shape.size && nearestAspect(shape.size, params?.aspectRatios ?? []);
  if (aspect) flags.push("--aspect_ratio", aspect);

  // A vector has no pixels to run out of, so extra resolution buys nothing.
  const resolution = shape.size && !vector && resolutionFor(shape.size, params?.resolutions ?? []);
  if (resolution) flags.push("--resolution", resolution);

  // JPG has no transparency to keep.
  if (shape.transparent && shape.fileType !== "jpg" && params?.transparent) flags.push("--background", "transparent");

  // Ideogram Vector needs its operation named whatever file type was asked for.
  if (vector || model === "ideogram_vector") flags.push(...(VECTOR_FLAGS[model] ?? []));

  return flags;
}

/** Why this request cannot work, found before anything is paid for. */
export function refuseShape(
  model: string,
  shape: RenderShape,
  referenceCount: number,
): string | undefined {
  if (shape.fileType !== "svg") return undefined;

  const vector = VECTOR_MODELS[model];
  if (!vector) return "That model cannot draw an SVG. Choose GPT Image 2.6, Recraft V4.1 or Ideogram Vector.";
  if (referenceCount > 0 && !vector.references) {
    return "That model cannot draw an SVG from reference images. Choose Ideogram Vector, or remove the references.";
  }
  return undefined;
}
