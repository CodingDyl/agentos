import { z } from "zod";

/**
 * What an image is for: its exact size, its file type, and what the model must
 * be told about that use. Email sizes are double the size they are shown at, so
 * they stay sharp on a high-density screen.
 */

export const FileTypeSchema = z.enum(["png", "jpg", "webp", "svg"]);
export type FileType = z.infer<typeof FileTypeSchema>;

export const MIN_IMAGE_SIZE = 16;
export const MAX_IMAGE_SIZE = 4096;

const side = z.number().int().min(MIN_IMAGE_SIZE).max(MAX_IMAGE_SIZE);
export const ImageSizeSchema = z.object({ width: side, height: side });
export type ImageSize = z.infer<typeof ImageSizeSchema>;

export interface CreativeFormat extends ImageSize {
  id: string;
  group: "Shapes" | "Social" | "Web" | "Email" | "Logo" | "Icon";
  label: string;
  /** The file type this use normally wants. The operator can change it. */
  fileType: FileType;
  /** Said to the model, so it composes for the use and not only the shape. */
  guidance?: string;
}

export const CREATIVE_FORMATS: readonly CreativeFormat[] = [
  { id: "square", group: "Shapes", label: "Square", width: 1536, height: 1536, fileType: "png" },
  { id: "portrait-4-5", group: "Shapes", label: "Portrait 4:5", width: 1536, height: 1920, fileType: "png" },
  { id: "portrait-3-4", group: "Shapes", label: "Portrait 3:4", width: 1536, height: 2048, fileType: "png" },
  { id: "portrait-2-3", group: "Shapes", label: "Portrait 2:3", width: 1365, height: 2048, fileType: "png" },
  { id: "landscape-4-3", group: "Shapes", label: "Landscape 4:3", width: 2048, height: 1536, fileType: "png" },
  { id: "landscape-3-2", group: "Shapes", label: "Landscape 3:2", width: 2048, height: 1365, fileType: "png" },
  { id: "wide-16-9", group: "Shapes", label: "Wide 16:9", width: 1920, height: 1080, fileType: "png" },
  { id: "tall-9-16", group: "Shapes", label: "Tall 9:16", width: 1080, height: 1920, fileType: "png" },
  { id: "cinema-21-9", group: "Shapes", label: "Cinema 21:9", width: 2016, height: 864, fileType: "png" },
  { id: "social-square", group: "Social", label: "Instagram square", width: 1080, height: 1080, fileType: "jpg", guidance: "a square social post that reads at a glance on a phone" },
  { id: "social-portrait", group: "Social", label: "Instagram portrait", width: 1080, height: 1350, fileType: "jpg", guidance: "a portrait social post that reads at a glance on a phone" },
  { id: "social-story", group: "Social", label: "Story or Reel cover", width: 1080, height: 1920, fileType: "jpg", guidance: "a full-screen vertical story, with the top and bottom sixth kept free of anything important" },
  { id: "linkedin-post", group: "Social", label: "LinkedIn post", width: 1200, height: 627, fileType: "jpg", guidance: "a landscape LinkedIn share image" },
  { id: "linkedin-cover", group: "Social", label: "LinkedIn cover", width: 1584, height: 396, fileType: "jpg", guidance: "a very wide profile cover, with the lower left kept clear for the profile photo" },
  { id: "x-header", group: "Social", label: "X header", width: 1500, height: 500, fileType: "jpg", guidance: "a very wide profile header, with the lower left kept clear for the profile photo" },
  { id: "youtube-thumbnail", group: "Social", label: "YouTube thumbnail", width: 1280, height: 720, fileType: "jpg", guidance: "a video thumbnail with one bold focal point that reads when small" },
  { id: "share-banner", group: "Web", label: "Share banner (Open Graph)", width: 1200, height: 630, fileType: "png", guidance: "a link preview banner, with the subject centred and clear margins" },
  { id: "web-hero", group: "Web", label: "Website hero", width: 2400, height: 1350, fileType: "webp", guidance: "a website hero image, with calm space where a headline can sit" },
  { id: "web-banner", group: "Web", label: "Website banner", width: 1920, height: 640, fileType: "webp", guidance: "a wide website banner, with calm space where a headline can sit" },
  { id: "web-card", group: "Web", label: "Card image", width: 1200, height: 900, fileType: "webp", guidance: "a card image with one clear subject" },
  { id: "email-header", group: "Email", label: "Email header", width: 1200, height: 400, fileType: "png", guidance: "an email header banner shown at 600 by 200 pixels, simple enough to read at that size" },
  { id: "email-hero", group: "Email", label: "Email hero", width: 1200, height: 800, fileType: "jpg", guidance: "an email hero image shown at 600 by 400 pixels, with one clear subject" },
  { id: "email-block", group: "Email", label: "Email square block", width: 600, height: 600, fileType: "jpg", guidance: "a small square image inside an email, with one clear subject" },
  { id: "email-divider", group: "Email", label: "Email divider", width: 1200, height: 120, fileType: "png", guidance: "a thin decorative divider strip for an email, with no text" },
  { id: "email-signature", group: "Email", label: "Email signature logo", width: 600, height: 200, fileType: "png", guidance: "a small horizontal logo for an email signature, readable when very small" },
  { id: "logo-mark", group: "Logo", label: "Logo mark", width: 1024, height: 1024, fileType: "svg", guidance: "a logo mark: one simple centred symbol, flat solid shapes, plain background, recognisable at small sizes" },
  { id: "logo-horizontal", group: "Logo", label: "Horizontal logo", width: 1536, height: 512, fileType: "svg", guidance: "a horizontal logo: symbol and name side by side, flat solid shapes, plain background" },
  { id: "logo-stacked", group: "Logo", label: "Stacked logo", width: 1280, height: 1024, fileType: "svg", guidance: "a stacked logo: symbol above the name, flat solid shapes, plain background" },
  { id: "favicon", group: "Icon", label: "Favicon", width: 512, height: 512, fileType: "svg", guidance: "a favicon: one bold centred shape filling the square, very few details, no text, clear at 16 pixels" },
  { id: "app-icon", group: "Icon", label: "App icon", width: 1024, height: 1024, fileType: "png", guidance: "an app icon: square, centred, full background to every edge, no rounded corners drawn, works at small sizes" },
];

export function findFormat(id: string | undefined): CreativeFormat | undefined {
  return CREATIVE_FORMATS.find((format) => format.id === id);
}

/**
 * The models that draw real vectors. Every other model makes pixels, and pixels
 * in an `.svg` file are not a vector.
 */
export const VECTOR_MODELS: Readonly<Record<string, { references: boolean }>> = {
  gpt_image_2_6: { references: false },
  recraft_v4_1: { references: false },
  ideogram_vector: { references: true },
};

/** The first vector model that can take this request. */
export function vectorModelFor(current: string, hasReferences: boolean): string {
  const works = (id: string) => VECTOR_MODELS[id] !== undefined && (!hasReferences || VECTOR_MODELS[id].references);
  return works(current) ? current : (Object.keys(VECTOR_MODELS).find(works) as string);
}

/** What one Higgsfield model accepts, read from its own parameter list. */
export const ModelParamsSchema = z.object({
  aspectRatios: z.array(z.string()),
  resolutions: z.array(z.string()),
  transparent: z.boolean(),
  references: z.boolean(),
});
export type ModelParams = z.infer<typeof ModelParamsSchema>;
export const ModelParamsResponseSchema = z.object({ params: ModelParamsSchema });

function ratioOf(value: string): number | undefined {
  const [width, height] = value.split(":").map(Number);
  return width > 0 && height > 0 ? width / height : undefined;
}

/** How far apart two shapes are, the same in either direction. */
function distance(size: ImageSize, ratio: string): number {
  return Math.abs(Math.log(size.width / size.height / (ratioOf(ratio) ?? Number.NaN)));
}

/** The supported shape closest to a size, or nothing when the model names none. */
export function nearestAspect(size: ImageSize, ratios: readonly string[]): string | undefined {
  return ratios
    .filter((ratio) => ratioOf(ratio) !== undefined)
    .sort((a, b) => distance(size, a) - distance(size, b))[0];
}

/** Whether reaching the exact size cuts off a part someone would notice. */
export function needsCrop(size: ImageSize, ratio: string | undefined): boolean {
  return ratio !== undefined && distance(size, ratio) > 0.03;
}
