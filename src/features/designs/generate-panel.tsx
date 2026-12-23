import { useState } from "react";
import { X } from "lucide-react";
import {
  findFormat,
  ImageSizeSchema,
  VECTOR_MODELS,
  vectorModelFor,
} from "@shared/creative-formats";
import type {
  DesignGeneration,
  Freedom,
} from "@shared/design-generation-types";
import { MAX_REFERENCE_IMAGES, MAX_VARIATIONS } from "@shared/design-generation-types";
import type { DesignAsset } from "@shared/agentos-types";
import { composeBrief, type ImageBrief } from "@shared/image-brief";
import { FilterToolbar } from "@/components/os";
import {
  FieldLabel,
  PAPER_FOCUS,
  PAPER_INPUT,
  PaperButton,
  PaperCard,
  SegmentedControl,
  Tag,
} from "@/components/paper";
import {
  useDesignLibrary,
  useGenerateDesigns,
  useGenerationCapability,
  useGenerationCost,
  useHiggsfieldAccount,
  useHiggsfieldModels,
  useModelParams,
  useProjects,
} from "@/lib/agentos/queries";
import { cn } from "@/lib/utils";
import { BriefForm } from "./brief-form";
import { GenerateReferencePicker } from "./generate-reference-picker";
import { OutputOptions, type OutputChoice } from "./output-options";

/**
 * Making concepts from a direction.
 *
 * The panel deliberately does two things a bare prompt box does not. It shows
 * what a click will cost before the click, because each variation is a
 * separate paid job and four of them is not four times as useful as one. And
 * it says who wrote the prompt that was rendered — the operator's sentence and
 * Hermes' reading of it are different things, and only one of them explains
 * the picture that comes back.
 */

type PromptMode = "text" | "guided";

const FREEDOMS: readonly { value: Freedom; label: string; help: string }[] = [
  { value: "close", label: "Stay close", help: "The same idea each time, framed or arranged another way." },
  { value: "distinct", label: "Different ideas", help: "A new idea each time. Your style and colours stay the same." },
  {
    value: "free",
    label: "Free play",
    help: "The AI chooses the style, layout and colours. It keeps your subject, your purpose and what you leave out.",
  },
];

export interface GeneratePanelProps {
  /** References chosen from the library, when any were. */
  references: DesignAsset[];
  onClose: () => void;
  onGenerated?: (generation: DesignGeneration) => void;
  /** Pre-fills the prompt, e.g. when regenerating from an existing concept. */
  initialPrompt?: string;
  className?: string;
}

export function GeneratePanel({
  references,
  onClose,
  onGenerated,
  initialPrompt,
  className,
}: GeneratePanelProps) {
  const { data: capability } = useGenerationCapability();
  const { data: projectsData } = useProjects();
  const projects = projectsData?.projects ?? [];

  const generate = useGenerateDesigns();

  // Unassigned by default. Not every image belongs to a project, and a
  // composer that silently attributed a loose experiment to whichever project
  // happened to sort first was filing work under the wrong name.
  const [project, setProject] = useState("");
  const [product, setProduct] = useState("");
  const [mode, setMode] = useState<PromptMode>("text");
  const [text, setText] = useState(initialPrompt ?? "");
  const [brief, setBrief] = useState<ImageBrief>({});
  const prompt = mode === "guided" ? composeBrief(brief) : text;
  const [output, setOutput] = useState<OutputChoice>(() => {
    const { id, width, height, fileType } = findFormat("tall-9-16")!;
    return { format: id, width: String(width), height: String(height), fileType, transparent: false };
  });
  const [freedom, setFreedom] = useState<Freedom>("distinct");
  const [count, setCount] = useState(1);
  const [refine, setRefine] = useState(true);
  const [generation, setGeneration] = useState<DesignGeneration>();
  // Starts from what was selected in the library; changed here from then on.
  // Videos never go to an image model as a reference.
  const [chosenReferences, setChosenReferences] = useState<DesignAsset[]>(() =>
    references.filter((asset) => asset.mediaType === "image").slice(0, MAX_REFERENCE_IMAGES),
  );

  // Products already used in this project, offered as suggestions rather than
  // as a fixed list: what counts as a product is the operator's business.
  const { data: library } = useDesignLibrary();
  const knownProducts = [
    ...new Set(
      (library?.assets ?? [])
        .filter((asset) => !project || asset.project === project)
        .map((asset) => asset.product)
        .filter((entry): entry is string => !!entry),
    ),
  ].sort();

  const account = useHiggsfieldAccount();
  const { data: models } = useHiggsfieldModels();
  const [model, setModel] = useState("");

  const preferredModel = model || capability?.generation.model || "gpt_image_2_5";
  const video = models?.some((entry) => entry.id === preferredModel && entry.kind === "video") ?? false;
  const vector = !video && output.fileType === "svg";
  // Only some models draw vectors. The preferred one comes back with the next
  // file type that is not SVG, because it is never overwritten here.
  const chosenModel = vector ? vectorModelFor(preferredModel, chosenReferences.length > 0) : preferredModel;
  const { data: params } = useModelParams(chosenModel, capability?.generation.available === true);

  const size = ImageSizeSchema.safeParse({ width: Number(output.width), height: Number(output.height) }).data;
  const shape = {
    size,
    fileType: video ? undefined : output.fileType,
    transparent: !video && output.fileType !== "jpg" && params?.transparent === true && output.transparent,
  };
  // One prompt per variation, or one that is free to change: both need writing.
  const plansIdeas = count > 1 || freedom === "free";
  const canRefine = project.length > 0 || plansIdeas;
  const ready = prompt.trim().length > 0 && size !== undefined;

  const changeMode = (next: PromptMode) => {
    // Nothing typed yet, so the guided answers are a better start than a blank box.
    if (next === "text" && text.trim().length === 0) setText(composeBrief(brief));
    setMode(next);
  };

  // Priced by Higgsfield, not by a constant: the same count costs a different
  // number of credits on a different model, and the button should say which.
  const cost = useGenerationCost({
    model: chosenModel,
    prompt,
    count,
    ...shape,
    enabled: capability?.generation.available === true,
  });

  const available = capability?.generation.available === true;

  const submit = () => {
    if (generate.isPending || !ready) return;

    generate.mutate(
      {
        project: project || undefined,
        product: product.trim() || undefined,
        model: chosenModel,
        prompt: prompt.trim(),
        referenceAssetIds: chosenReferences.map((asset) => asset.id),
        format: output.format === "custom" ? undefined : output.format,
        ...shape,
        freedom,
        brief: mode === "guided" ? brief : undefined,
        count,
        refinePrompt: refine,
      },
      {
        onSuccess: (result) => {
          setGeneration(result);
          onGenerated?.(result);
        },
      },
    );
  };

  const failure =
    generate.error instanceof Error ? generate.error.message : undefined;

  return (
    <PaperCard className={cn("p-5", className)}>
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-paper-moss">Generate visual</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close generate"
            className={cn("rounded-md p-1 text-paper-sage transition-colors hover:bg-paper-stone hover:text-paper-moss", PAPER_FOCUS)}
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Said before anything is attempted, for the same reason the visual
            review says it: a button that starts a job which cannot run is
            worse than one that explains itself. */}
        {!available ? (
          <div className="mt-5 border-t border-paper-mist pt-5">
            <Tag tone="flame">Generation unavailable</Tag>
            <p className="mt-3 max-w-[62ch] text-[14px] leading-5 text-paper-char">
              {capability?.generation.reason ??
                "Concepts cannot be rendered on this machine."}
            </p>
          </div>
        ) : (
          <>
            {projects.length > 0 ? (
              <div className="mt-6 flex flex-wrap items-start gap-x-8 gap-y-5">
                <div className="min-w-0 flex-1">
                  <FieldLabel>Workspace</FieldLabel>
                  <FilterToolbar
                    label="Workspace"
                    groups={[
                      {
                        id: "workspace",
                        label: "Workspace",
                        value: project,
                        emptyValue: "",
                        searchable: true,
                        onChange: (next) => {
                          setProject(next);
                          if (!next) setProduct("");
                        },
                        options: [
                          { value: "", label: "No workspace" },
                          ...projects.map((entry) => ({ value: entry.slug, label: entry.name })),
                        ],
                      },
                    ]}
                  />
                </div>

                {/* Only meaningful inside a project: `chef` on its own says
                    nothing about which product's Chef. */}
                {project ? (
                  <label className="block">
                    <FieldLabel>Product</FieldLabel>
                    <input
                      value={product}
                      onChange={(event) => setProduct(event.target.value)}
                      placeholder="chef"
                      list="creative-products"
                      className={cn(PAPER_INPUT, "w-40")}
                    />
                    <datalist id="creative-products">
                      {knownProducts.map((entry) => (
                        <option key={entry} value={entry} />
                      ))}
                    </datalist>
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className="mt-6">
              <SegmentedControl<PromptMode>
                label="How to write the prompt"
                value={mode}
                onChange={changeMode}
                options={[
                  { value: "text", label: "Write it myself" },
                  { value: "guided", label: "Guided form" },
                ]}
              />
            </div>

            <div className="mt-4">
              {mode === "guided" ? (
                <BriefForm brief={brief} onChange={setBrief} />
              ) : (
                <label className="block">
                  <FieldLabel>Prompt</FieldLabel>
                  <textarea
                    autoFocus
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    rows={4}
                    placeholder="Explore a warmer, more conversational AI Chef screen"
                    className={cn(PAPER_INPUT, "w-full resize-y py-2.5 leading-6")}
                  />
                </label>
              )}
            </div>

            {/* What the operator typed and what gets rendered are different
                things when this is on, so it is stated rather than implied. */}
            <label className="mt-3 flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={refine && canRefine}
                disabled={!canRefine}
                onChange={(event) => setRefine(event.target.checked)}
                className={cn("mt-0.5 size-3.5 accent-[var(--paper-blue)]", PAPER_FOCUS)}
              />
              <span className="text-[13px] leading-5 text-paper-char">
                {plansIdeas
                  ? `Let Hermes write ${count > 1 ? "a different prompt for each variation" : "the prompt"}${project ? ", using the project's own context" : ""}`
                  : project
                    ? "Let Hermes rewrite this using the project's own context"
                    : "Hermes rewrites prompts from a project's context. Choose a project to use it"}
              </span>
            </label>

            <GenerateReferencePicker
              references={chosenReferences}
              onChange={setChosenReferences}
              project={project}
            />

            <OutputOptions value={output} onChange={setOutput} size={size} params={params} video={video} />

            <div className="mt-6 flex flex-wrap gap-x-8 gap-y-6">
              {models && models.length > 0 ? (
                <label className="block">
                  <FieldLabel>Model</FieldLabel>
                  <select
                    value={chosenModel}
                    onChange={(event) => setModel(event.target.value)}
                    className={cn(PAPER_INPUT, "w-56")}
                  >
                    <optgroup label="Image">
                      {models.filter((entry) => entry.kind === "image" && (!vector || VECTOR_MODELS[entry.id])).map((entry) => (
                        <option key={entry.id} value={entry.id}>{entry.name}</option>
                      ))}
                    </optgroup>
                    {!vector ? (
                      <optgroup label="Video">
                        {models.filter((entry) => entry.kind === "video").map((entry) => (
                          <option key={entry.id} value={entry.id}>{entry.name}</option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                </label>
              ) : null}

              <div>
                <FieldLabel>Variations</FieldLabel>
                <SegmentedControl
                  label="How many variations"
                  value={String(count)}
                  onChange={(value) => setCount(Number(value))}
                  options={Array.from({ length: MAX_VARIATIONS }, (_, index) => ({
                    value: String(index + 1),
                    label: String(index + 1),
                  }))}
                />
              </div>

              <div>
                <FieldLabel>AI freedom</FieldLabel>
                <SegmentedControl<Freedom>
                  label="How much freedom the AI has"
                  value={freedom}
                  onChange={setFreedom}
                  options={FREEDOMS}
                />
              </div>
            </div>

            <p className="mt-2 text-[13px] leading-5 text-paper-sage">
              {FREEDOMS.find((entry) => entry.value === freedom)?.help}
              {plansIdeas ? "" : " Choose two or more variations to compare ideas."}
              {vector ? " SVG needs a model that draws vectors, so the model list is shorter." : ""}
            </p>

            {/* The number that stops a click being a surprise — and it is the
                number Higgsfield will actually charge, asked for this model
                and this many variations, not a constant that was once close. */}
            <p className="mt-4 text-[13px] text-paper-sage">
              {cost.data?.unavailable
                ? cost.data.unavailable
                : cost.data
                  ? `${cost.data.total} credit${cost.data.total === 1 ? "" : "s"}: ${cost.data.perJob} per variation, each its own job`
                  : "Pricing this generation…"}
              {account.data?.credits !== undefined ? (
                <span className={account.data.credits < (cost.data?.total ?? 0) ? "font-medium text-paper-flame-deep" : undefined}>
                  {" · "}
                  {account.data.credits} remaining
                </span>
              ) : null}
            </p>

            <div className="mt-5">
              <PaperButton
                variant="amber"
                onClick={submit}
                disabled={!ready || generate.isPending}
              >
                {generate.isPending ? "Generating…" : "Generate"}
              </PaperButton>
            </div>
          </>
        )}

        {generation ? (
          <GenerationResult className="mt-6" generation={generation} />
        ) : null}

        {failure ? (
          <p role="alert" className="mt-5 text-[14px] leading-5 text-paper-flame-deep">{failure}</p>
        ) : null}
      </div>
    </PaperCard>
  );
}

/**
 * What one generation produced.
 *
 * A failed generation is shown as fully as a successful one. The reason a
 * render was refused — a plan, a session, a model — is the actionable part,
 * and hiding it behind a toast would make the same failure a mystery twice.
 */
export function GenerationResult({
  generation,
  className,
}: {
  generation: DesignGeneration;
  className?: string;
}) {
  const failed = generation.status === "failed";

  return (
    <div className={cn("border-t border-paper-mist pt-5", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <Tag tone={failed ? "flame" : "green"}>
          {failed
            ? "Generation failed"
            : `${generation.results.length} result${
                generation.results.length === 1 ? "" : "s"
              }`}
        </Tag>
        {generation.promptBy ? (
          <span className="text-[13px] text-paper-sage">
            Prompt by {generation.promptBy}
          </span>
        ) : null}
      </div>

      {generation.error ? (
        <p className="mt-3 max-w-[62ch] text-[14px] leading-5 text-paper-char">
          {generation.error}
        </p>
      ) : null}

      <RenderedPrompts generation={generation} />
    </div>
  );
}

/**
 * The prompts that were drawn, not the one that was typed. When each variation
 * had its own, this is the only record of what makes them different.
 */
export function RenderedPrompts({ generation }: { generation: DesignGeneration }) {
  const ideas = generation.results.filter((result) => result.idea);

  if (ideas.length > 0) {
    return (
      <div className="mt-4">
        <h3 className="text-[13px] font-semibold text-paper-moss">{ideas.length === 1 ? "Rendered idea" : "Rendered ideas"}</h3>
        <dl className="mt-1.5 grid max-w-[70ch] gap-3">
          {ideas.map((result) => (
            <div key={result.assetId}>
              <dt className="text-[14px] leading-5 font-medium text-paper-moss">{result.idea}</dt>
              <dd className="mt-0.5 text-[14px] leading-5 break-words whitespace-pre-line text-paper-char">{result.prompt}</dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }

  if (!generation.finalPrompt || generation.finalPrompt === generation.request.prompt) return null;

  return (
    <div className="mt-4">
      <h3 className="text-[13px] font-semibold text-paper-moss">Rendered prompt</h3>
      <p className="mt-1.5 max-w-[62ch] text-[14px] leading-5 whitespace-pre-line text-paper-char">{generation.finalPrompt}</p>
    </div>
  );
}
