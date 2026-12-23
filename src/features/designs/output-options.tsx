import {
  CREATIVE_FORMATS,
  findFormat,
  MAX_IMAGE_SIZE,
  MIN_IMAGE_SIZE,
  nearestAspect,
  needsCrop,
  type FileType,
  type ImageSize,
  type ModelParams,
} from "@shared/creative-formats";
import { FieldLabel, PAPER_INPUT, PaperSwitch, SegmentedControl } from "@/components/paper";
import { cn } from "@/lib/utils";

/** What comes out: the use, the exact size, the file type and the background. */

export interface OutputChoice {
  /** A `CREATIVE_FORMATS` id, or `custom`. */
  format: string;
  /** Text while it is typed; only read when the format is `custom`. */
  width: string;
  height: string;
  fileType: FileType;
  transparent: boolean;
}

const FILE_TYPES: readonly { value: FileType; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG" },
  { value: "webp", label: "WebP" },
  { value: "svg", label: "SVG" },
];

const GROUPS = [...new Set(CREATIVE_FORMATS.map((format) => format.group))];

function sizeNote(
  { format, fileType }: OutputChoice,
  size: ImageSize | undefined,
  params: ModelParams | undefined,
  video: boolean,
): string {
  if (!size) return `Use whole numbers from ${MIN_IMAGE_SIZE} to ${MAX_IMAGE_SIZE}.`;

  const aspect = nearestAspect(size, params?.aspectRatios ?? []);
  if (video) return `Video uses the closest shape the model has${aspect ? `: ${aspect}` : ""}. It is not resized.`;
  if (fileType === "svg") {
    return format === "favicon"
      ? "A real vector. Open the result to download the full favicon pack."
      : `A real vector: it stays sharp at any size.${aspect && needsCrop(size, aspect) ? ` This model's closest shape is ${aspect}.` : ""}`;
  }
  const saved = `Saved at exactly ${size.width} × ${size.height}.`;
  if (aspect && needsCrop(size, aspect)) return `${saved} This model draws ${aspect}, then AgentOS crops the edges.`;
  if (findFormat(format)?.group === "Email") return `${saved} That is double the size it is shown at, so it stays sharp.`;
  return saved;
}

export function OutputOptions({
  value,
  onChange,
  size,
  params,
  video,
}: {
  value: OutputChoice;
  onChange: (value: OutputChoice) => void;
  /** The chosen size, or nothing when a custom size is not valid yet. */
  size: ImageSize | undefined;
  params: ModelParams | undefined;
  /** A video model takes a shape and nothing else. */
  video: boolean;
}) {
  const custom = value.format === "custom";
  const email = findFormat(value.format)?.group === "Email";

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
        <label className="block">
          <FieldLabel>Size</FieldLabel>
          <select
            value={value.format}
            onChange={(event) => {
              const format = findFormat(event.target.value);
              onChange(
                format
                  ? { ...value, format: format.id, width: String(format.width), height: String(format.height), fileType: format.fileType }
                  : { ...value, format: "custom" },
              );
            }}
            className={cn(PAPER_INPUT, "w-72 max-w-full")}
          >
            {GROUPS.map((group) => (
              <optgroup key={group} label={group}>
                {CREATIVE_FORMATS.filter((format) => format.group === group).map((format) => (
                  <option key={format.id} value={format.id}>
                    {format.label} · {format.width} × {format.height}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Your own">
              <option value="custom">Custom size</option>
            </optgroup>
          </select>
        </label>

        {custom
          ? (["width", "height"] as const).map((side) => (
              <label key={side} className="block">
                <FieldLabel>{side === "width" ? "Width (px)" : "Height (px)"}</FieldLabel>
                <input
                  type="number"
                  inputMode="numeric"
                  min={MIN_IMAGE_SIZE}
                  max={MAX_IMAGE_SIZE}
                  value={value[side]}
                  aria-invalid={!size}
                  onChange={(event) => onChange({ ...value, [side]: event.target.value })}
                  className={cn(PAPER_INPUT, "w-28 tabular-nums")}
                />
              </label>
            ))
          : null}

        {!video ? (
          <div>
            <FieldLabel>File type</FieldLabel>
            <SegmentedControl<FileType>
              label="Choose a file type"
              value={value.fileType}
              onChange={(fileType) => onChange({ ...value, fileType })}
              options={FILE_TYPES}
            />
          </div>
        ) : null}

        {!video && value.fileType !== "jpg" && params?.transparent ? (
          <div>
            <FieldLabel>Transparent background</FieldLabel>
            <div className="flex min-h-[var(--control-height)] items-center">
              <PaperSwitch
                label="Transparent background"
                checked={value.transparent}
                onChange={(transparent) => onChange({ ...value, transparent })}
              />
            </div>
          </div>
        ) : null}
      </div>

      <p className={cn("mt-2 text-[13px] leading-5", size ? "text-paper-sage" : "text-paper-flame-deep")}>
        {sizeNote(value, size, params, video)}
        {!video && email && (value.fileType === "svg" || value.fileType === "webp")
          ? " Many email apps cannot show this file type. PNG and JPG are safe."
          : ""}
      </p>
    </div>
  );
}
