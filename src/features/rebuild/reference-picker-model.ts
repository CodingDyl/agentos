/** Pure rules behind the rebuild reference picker. No React, no fetching. */

/** The most references one rebuild is handed (the server caps a job at the same number). */
export const MAX_REFERENCES = 12;
/** The design library refuses images over this size. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

/**
 * Pulls web addresses out of pasted text: one per line, or separated by spaces
 * or commas. A bare `example.com/pricing` gets `https://`. Repeats are dropped.
 * Anything that is not a plausible http(s) address comes back in `rejected`.
 */
export function parseLinks(text: string): { urls: string[]; rejected: string[] } {
  const urls: string[] = [];
  const rejected: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const token = raw.trim();
    if (!token) continue;
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(token) ? token : `https://${token}`;
    let url: URL | undefined;
    try {
      url = new URL(candidate);
    } catch {
      url = undefined;
    }
    if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) {
      rejected.push(token);
      continue;
    }
    if (!urls.includes(url.href)) urls.push(url.href);
  }
  return { urls, rejected };
}

/** Adds the id when absent and there is room, removes it when present. */
export function toggleReference(value: readonly string[], id: string, max = MAX_REFERENCES): string[] {
  if (value.includes(id)) return value.filter((entry) => entry !== id);
  return value.length >= max ? [...value] : [...value, id];
}

/** Appends ids that are not already chosen, up to the limit. `dropped` counts what did not fit. */
export function addReferences(value: readonly string[], ids: readonly string[], max = MAX_REFERENCES): { next: string[]; dropped: number } {
  const next = [...value];
  let dropped = 0;
  for (const id of ids) {
    if (next.includes(id)) continue;
    if (next.length >= max) dropped += 1;
    else next.push(id);
  }
  return { next, dropped };
}

/** Why a file cannot be uploaded as a reference, or undefined when it can. */
export function imageProblem(file: { name: string; type: string; size: number }): string | undefined {
  if (!file.type.startsWith("image/")) return `${file.name} is not an image.`;
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_IMAGE_BYTES) return `${file.name} is over 25 MB.`;
  return undefined;
}

export function remainingSlots(value: readonly string[], max = MAX_REFERENCES): number {
  return Math.max(0, max - value.length);
}
