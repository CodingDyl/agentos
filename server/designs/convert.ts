import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { FileType, ImageSize } from "../../shared/creative-formats";
import { readDimensions } from "./media";

/**
 * Exact sizes and file types, made on this machine.
 *
 * Uses macOS' own `sips`, like thumbnails do, and `cwebp` for WebP, which
 * `sips` cannot write. File names are fixed here and never come from a caller.
 */

const run = promisify(execFile);
const TIMEOUT_MS = 30_000;

/** Runs `work` in a throwaway folder that is always removed. */
async function inTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "agentos-image-"));
  try {
    return await work(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** The size to scale to so that a centre crop to `target` leaves no gap. */
export function coverSize(source: ImageSize, target: ImageSize): ImageSize {
  const scale = Math.max(target.width / source.width, target.height / source.height);
  return {
    width: Math.max(target.width, Math.round(source.width * scale)),
    height: Math.max(target.height, Math.round(source.height * scale)),
  };
}

/** Any image `sips` reads, SVG included, as a PNG that fills `size` exactly. */
export async function toPng(data: Buffer, extension: string, size?: ImageSize): Promise<Buffer> {
  return inTempDir(async (dir) => {
    const input = path.join(dir, `in${extension}`);
    const scaled = path.join(dir, "scaled.png");
    const output = path.join(dir, "out.png");
    await fs.writeFile(input, data);

    const source = readDimensions(data);
    const cover = size && source && coverSize(source, size);
    await run(
      "sips",
      ["-s", "format", "png", ...(cover ? ["-z", String(cover.height), String(cover.width)] : []), input, "--out", scaled],
      { timeout: TIMEOUT_MS },
    );
    if (!size || !cover) return fs.readFile(scaled);

    await run("sips", ["-c", String(size.height), String(size.width), scaled, "--out", output], { timeout: TIMEOUT_MS });
    return fs.readFile(output);
  });
}

async function fromPng(png: Buffer, fileType: "jpg" | "webp"): Promise<Buffer> {
  return inTempDir(async (dir) => {
    const input = path.join(dir, "in.png");
    const output = path.join(dir, `out.${fileType}`);
    await fs.writeFile(input, png);

    if (fileType === "webp") await run("cwebp", ["-quiet", "-q", "88", input, "-o", output], { timeout: TIMEOUT_MS });
    else await run("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "88", input, "--out", output], { timeout: TIMEOUT_MS });

    return fs.readFile(output);
  });
}

export interface FinishedImage {
  data: Buffer;
  extension: string;
  /** Set when the image was kept, but not in the form that was asked for. */
  note?: string;
}

/**
 * A rendered image in the size and file type asked for.
 *
 * Never throws: the image is already paid for, so a conversion that fails keeps
 * the best version there is and says what is different about it.
 */
export async function finishImage(
  data: Buffer,
  extension: string,
  wanted: { size?: ImageSize; fileType?: FileType },
): Promise<FinishedImage> {
  // A vector scales to any size, so there is nothing to resize.
  if (extension === ".svg" && (wanted.fileType === "svg" || !wanted.fileType)) return { data, extension };
  if (!wanted.size && !wanted.fileType) return { data, extension };

  const now = readDimensions(data);
  const fits = !wanted.size || (now?.width === wanted.size.width && now.height === wanted.size.height);
  if (fits && (!wanted.fileType || extension === `.${wanted.fileType}`)) return { data, extension };

  let png: Buffer;
  try {
    png = await toPng(data, extension, wanted.size);
  } catch {
    return { data, extension, note: "The image could not be resized or converted, so the original was kept." };
  }

  if (wanted.fileType === "svg") {
    return { data: png, extension: ".png", note: "The model returned pixels instead of a vector, so this was saved as PNG." };
  }
  if (wanted.fileType !== "jpg" && wanted.fileType !== "webp") return { data: png, extension: ".png" };

  try {
    return { data: await fromPng(png, wanted.fileType), extension: `.${wanted.fileType}` };
  } catch {
    const hint = wanted.fileType === "webp" ? " WebP needs `cwebp`: run `brew install webp`." : "";
    return { data: png, extension: ".png", note: `Saved as PNG because ${wanted.fileType.toUpperCase()} could not be written.${hint}` };
  }
}
