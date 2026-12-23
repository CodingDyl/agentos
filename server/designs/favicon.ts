import type { ImageSize } from "../../shared/creative-formats";
import { buildZip } from "../traction/zip";
import { toPng } from "./convert";

/**
 * Everything a website needs from one square image.
 *
 * Built when it is downloaded, so the library keeps one picture and not eight
 * copies of it.
 */

const ICO_SIZES = [16, 32, 48];

const PNG_FILES: readonly { name: string; size: number }[] = [
  { name: "favicon-16x16.png", size: 16 },
  { name: "favicon-32x32.png", size: 32 },
  { name: "favicon-48x48.png", size: 48 },
  { name: "apple-touch-icon.png", size: 180 },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
];

/** An `.ico` file: a small directory followed by whole PNGs. */
export function buildIco(images: readonly { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2); // Type 1: icon.
  header.writeUInt16LE(images.length, 4);

  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const at = 6 + index * 16;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4); // Colour planes.
    header.writeUInt16LE(32, at + 6); // Bits per pixel.
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });

  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

/** A stretched or cropped icon is a wrong icon, so only a square is accepted. */
export function isSquare(size: Partial<ImageSize>): boolean {
  if (!size.width || !size.height) return false;
  return Math.abs(size.width - size.height) / Math.max(size.width, size.height) <= 0.02;
}

type Rasterise = (data: Buffer, extension: string, size: ImageSize) => Promise<Buffer>;

export async function buildFaviconPack(
  data: Buffer,
  extension: string,
  rasterise: Rasterise = toPng,
): Promise<Buffer> {
  const bySize = new Map<number, Buffer>();
  for (const { size } of PNG_FILES) {
    bySize.set(size, await rasterise(data, extension, { width: size, height: size }));
  }
  const at = (size: number) => bySize.get(size) as Buffer;
  const vector = extension === ".svg";

  const manifest = {
    icons: [192, 512].map((size) => ({ src: `/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png" })),
  };
  const html = [
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    ...(vector ? ['<link rel="icon" href="/favicon.svg" type="image/svg+xml">'] : []),
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    "",
  ].join("\n");

  return buildZip([
    { name: "favicon.ico", data: buildIco(ICO_SIZES.map((size) => ({ size, png: at(size) }))) },
    ...(vector ? [{ name: "favicon.svg", data }] : []),
    ...PNG_FILES.map(({ name, size }) => ({ name, data: at(size) })),
    { name: "site.webmanifest", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) },
    { name: "add-to-head.html", data: Buffer.from(html) },
  ]);
}
