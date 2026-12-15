import type { DesignAsset } from "@shared/agentos-types";
import { Link2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { PAPER_FOCUS, PAPER_INPUT, PaperButton } from "@/components/paper";
import { AgentOSRequestError } from "@/lib/agentos/client";
import { useUploadDesignAsset } from "@/lib/agentos/queries";
import { useAddTasteUrl, useTaste } from "@/lib/agentos/taste";
import { cn } from "@/lib/utils";
import { addReferences, imageProblem, MAX_REFERENCES, parseLinks, remainingSlots, toggleReference } from "./reference-picker-model";

/**
 * Inspiration for a website rebuild, three ways, all ending in the Taste Vault:
 * paste links (photographed), upload images, or pick what the vault already has.
 * It only reports asset ids; the rebuild attaches them to its workspace.
 */

interface Attempt {
  key: string;
  label: string;
  status: "pending" | "failed";
  message?: string;
}

const messageOf = (error: unknown, fallback: string) => (error instanceof AgentOSRequestError || error instanceof Error ? error.message : fallback);
const thumb = "size-full object-cover";
const tile = "relative aspect-square overflow-hidden rounded-md border border-paper-mist bg-paper-stone";

export function ReferencePicker({ value, onChange, disabled = false }: { value: string[]; onChange: (assetIds: string[]) => void; disabled?: boolean }) {
  const vault = useTaste();
  const addUrl = useAddTasteUrl();
  const upload = useUploadDesignAsset();
  const [text, setText] = useState("");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [note, setNote] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const counter = useRef(0);

  // Async work finishes after a render; always add to the newest selection.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const [added, setAdded] = useState<Record<string, DesignAsset>>({});

  const byId = useMemo(() => {
    const map = new Map<string, DesignAsset>();
    for (const asset of vault.data ?? []) map.set(asset.id, asset);
    for (const asset of Object.values(added)) if (!map.has(asset.id)) map.set(asset.id, asset);
    return map;
  }, [vault.data, added]);

  const library = (vault.data ?? []).filter((asset) => asset.mediaType !== "video");
  const full = value.length >= MAX_REFERENCES;

  const take = useCallback(
    (asset: DesignAsset) => {
      setAdded((current) => ({ ...current, [asset.id]: asset }));
      const { next, dropped } = addReferences(latest.current, [asset.id]);
      latest.current = next;
      onChange(next);
      if (dropped > 0) setNote(`Only ${MAX_REFERENCES} references fit. The extra one is saved in the vault, not selected.`);
    },
    [onChange],
  );

  const setAttempt = (key: string, patch: Partial<Attempt> | null) =>
    setAttempts((current) => (patch ? current.map((a) => (a.key === key ? { ...a, ...patch } : a)) : current.filter((a) => a.key !== key)));

  const start = (label: string): string => {
    counter.current += 1;
    const key = `attempt-${counter.current}`;
    setAttempts((current) => [...current, { key, label, status: "pending" }]);
    return key;
  };

  const addLink = async (url: string, key: string) => {
    try {
      const { asset } = await addUrl.mutateAsync(url);
      take(asset);
      setAttempt(key, null);
    } catch (error) {
      setAttempt(key, { status: "failed", message: messageOf(error, "That page could not be added.") });
    }
  };

  const submitLinks = () => {
    const { urls, rejected } = parseLinks(text);
    setNote(rejected.length > 0 ? `Skipped: ${rejected.join(", ")}. Those are not web addresses.` : "");
    if (urls.length === 0) return;
    setText("");
    // One page at a time: each is a browser photograph.
    void (async () => {
      for (const url of urls) await addLink(url, start(url));
    })();
  };

  const addFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    const problems: string[] = [];
    for (const file of list) {
      const problem = imageProblem(file);
      if (problem) {
        problems.push(problem);
        continue;
      }
      const key = start(file.name);
      upload
        .mutateAsync({ file, options: { type: "reference" } })
        .then((asset) => {
          take(asset);
          setAttempt(key, null);
        })
        .catch((error: unknown) => setAttempt(key, { status: "failed", message: messageOf(error, "That image could not be uploaded.") }));
    }
    setNote(problems.join(" "));
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled && event.dataTransfer.files.length > 0) addFiles(event.dataTransfer.files);
  };

  // A selected id the vault no longer knows (deleted elsewhere) is dropped.
  const vaultLoaded = Boolean(vault.data);
  useEffect(() => {
    if (!vaultLoaded) return;
    const gone = value.filter((id) => !byId.has(id));
    if (gone.length > 0) onChange(value.filter((id) => !gone.includes(id)));
  }, [vaultLoaded, byId, onChange, value]);

  const pendingCount = attempts.filter((a) => a.status === "pending").length;
  const locked = disabled;

  return (
    <fieldset disabled={locked} className="min-w-0 space-y-6 border-0 p-0">
      <legend className="sr-only">Inspiration references</legend>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[16px] leading-6 font-semibold text-paper-moss">Inspiration references</h3>
        <p className="text-[13px] leading-5 text-paper-sage tabular-nums" aria-live="polite">
          {value.length} of {MAX_REFERENCES} chosen
        </p>
      </div>

      {/* Chosen */}
      <section aria-label="Chosen references">
        {value.length === 0 ? (
          <p className="text-[14px] leading-5 text-paper-sage">None chosen yet. Add a link, upload an image, or pick from the vault below.</p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {value.map((id) => {
              const asset = byId.get(id);
              const name = asset?.filename ?? "Reference";
              return (
                <li key={id} className={tile}>
                  {asset ? <img src={asset.thumbnailUrl} alt={asset.notes ? `${name}: ${asset.notes}` : name} loading="lazy" className={thumb} /> : null}
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => onChange(value.filter((entry) => entry !== id))}
                    className={cn(
                      "absolute top-0 right-0 inline-flex size-11 cursor-pointer items-start justify-end p-1.5 text-paper-moss",
                      PAPER_FOCUS,
                    )}
                  >
                    <span className="inline-flex size-6 items-center justify-center rounded-md bg-paper-linen/90 border border-paper-mist">
                      <X className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {full ? <p className="mt-3 text-[13px] leading-5 text-paper-char">You have chosen the maximum of {MAX_REFERENCES}. Remove one to add another.</p> : null}
      </section>

      {/* Links */}
      {/* A div, not a form: the picker sits inside the start form, and forms cannot nest. */}
      <div className="space-y-2">
        <label htmlFor="reference-links" className="block text-[14px] leading-5 font-medium text-paper-moss">
          Add links
        </label>
        <p id="reference-links-hint" className="text-[13px] leading-5 text-paper-sage">
          One or more web addresses, one per line. Each page is photographed and kept in the Taste Vault.
        </p>
        <textarea
          id="reference-links"
          aria-describedby="reference-links-hint"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={3}
          disabled={full}
          placeholder="stripe.com/pricing"
          className={cn(PAPER_INPUT, "block w-full resize-y py-2.5 disabled:opacity-60", PAPER_FOCUS)}
        />
        <PaperButton variant="ghost" className="min-h-11" disabled={full || text.trim() === ""} onClick={submitLinks}>
          <Link2 className="size-3.5" aria-hidden="true" />
          Add links
        </PaperButton>
      </div>

      {/* Upload */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!locked) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed p-4 transition-colors duration-150 motion-reduce:transition-none",
          dragging ? "border-primary bg-paper-stone" : "border-paper-ash",
        )}
      >
        <div className="min-w-0">
          <p className="text-[14px] leading-5 font-medium text-paper-moss">Upload images</p>
          <p className="text-[13px] leading-5 text-paper-sage">Drop screenshots here, or choose files. PNG, JPG, WebP or GIF, up to 25 MB each.</p>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <PaperButton variant="ghost" className="min-h-11" disabled={full} onClick={() => fileInput.current?.click()}>
          <Upload className="size-3.5" aria-hidden="true" />
          Choose images
        </PaperButton>
      </div>

      {/* Progress and problems */}
      <div aria-live="polite" className="space-y-2 empty:hidden">
        {pendingCount > 0 ? <p className="text-[14px] leading-5 text-paper-char">Working on {pendingCount}. A page can take ten seconds or more.</p> : null}
        {note ? <p className="text-[14px] leading-5 text-paper-char">{note}</p> : null}
      </div>
      {attempts.length > 0 ? (
        <ul className="space-y-2">
          {attempts.map((attempt) => (
            <li key={attempt.key} className="flex items-start justify-between gap-3 rounded-md border border-paper-mist bg-paper-linen p-3 text-[13px] leading-5">
              <div className="min-w-0">
                <p className="truncate text-paper-moss">{attempt.label}</p>
                {attempt.status === "pending" ? (
                  <p className="text-paper-sage">Adding…</p>
                ) : (
                  <p role="alert" className="text-paper-flame-deep">
                    Failed. {attempt.message} {attempt.label.startsWith("http") ? "You can save a screenshot of the page and upload that instead." : ""}
                  </p>
                )}
              </div>
              {attempt.status === "failed" ? (
                <PaperButton variant="quiet" className="min-h-11 shrink-0" aria-label={`Dismiss ${attempt.label}`} onClick={() => setAttempt(attempt.key, null)}>
                  Dismiss
                </PaperButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {/* Vault */}
      <section aria-labelledby="reference-vault-heading">
        <h4 id="reference-vault-heading" className="mb-3 text-[14px] leading-5 font-medium text-paper-moss">
          From Taste Vault
        </h4>
        {vault.isPending ? (
          <ul aria-label="Loading references" className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {Array.from({ length: 6 }, (_, index) => (
              <li key={index} className={cn(tile, "motion-safe:animate-pulse")} />
            ))}
          </ul>
        ) : vault.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-[14px] leading-5 text-paper-flame-deep">
            <span>The vault could not be read. {vault.error.message}</span>
            <PaperButton variant="ghost" className="min-h-11" onClick={() => void vault.refetch()}>
              Try again
            </PaperButton>
          </div>
        ) : library.length === 0 ? (
          <p className="text-[14px] leading-5 text-paper-sage">The vault is empty. Anything you add above is saved there for next time.</p>
        ) : (
          <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4 lg:grid-cols-6">
            {library.map((asset) => {
              const chosen = value.includes(asset.id);
              const blocked = !chosen && full;
              return (
                <li key={asset.id} className={cn(tile, chosen && "border-primary ring-1 ring-primary")}>
                  <button
                    type="button"
                    aria-pressed={chosen}
                    disabled={blocked}
                    onClick={() => onChange(toggleReference(value, asset.id))}
                    className={cn("block size-full min-h-11 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50", PAPER_FOCUS)}
                  >
                    <img src={asset.thumbnailUrl} alt="" loading="lazy" className={thumb} />
                    <span className="sr-only">{asset.notes ? `${asset.filename}: ${asset.notes}` : asset.filename}</span>
                    {chosen ? (
                      <span className="absolute bottom-1 left-1 rounded-sm bg-primary px-1.5 text-[12px] leading-5 font-medium text-primary-foreground">Chosen</span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {remainingSlots(value) === 0 ? null : <p className="sr-only">{remainingSlots(value)} more can be chosen.</p>}
      </section>
    </fieldset>
  );
}
