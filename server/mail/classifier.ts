import type { MailClassifier } from "../../shared/mail-types";
import { isAiEnabled, isPlansOnly } from "../ai-stack/settings";
import { isJevConfigured } from "./jev-client";

/**
 * Which classifier sorts the inbox right now.
 *
 * Jev when it is configured and switched on; otherwise `manual`, which lists
 * threads unsorted. A new provider is one more branch here and one more value
 * in `MailClassifierSchema` — the page and the store do not change.
 *
 * In plans-only mode the value is still `jev`: the same questions are asked,
 * of a local model or a plan, and the inbox is sorted the same way.
 */
export function activeMailClassifier(): MailClassifier {
  if (isPlansOnly()) return "jev";
  return isJevConfigured() && isAiEnabled("jev") ? "jev" : "manual";
}
