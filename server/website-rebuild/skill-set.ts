import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BuildMode, RebuildStageId } from "../../shared/website-rebuild-types";

/**
 * Which skills a rebuild worker job may read, per stage and build mode. The
 * folders become `claudeReadOnlyRoots`. AgentOS's own `skills/` folder wins
 * over `~/.claude/skills` when both hold the same id.
 */

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SAFE_ID = /^[a-z0-9][a-z0-9._-]*$/i;

const DESIGN_STAGES: ReadonlySet<RebuildStageId> = new Set(["storyboard", "hero", "build"]);
const UI_STAGES: ReadonlySet<RebuildStageId> = new Set(["hero", "build", "functions"]);

export function skillsForStage(stage: RebuildStageId, mode: BuildMode): string[] {
  const ids: string[] = [];
  if (DESIGN_STAGES.has(stage)) ids.push("website-design-direction");
  ids.push("website-build-practices");
  if (UI_STAGES.has(stage)) ids.push("impeccable", "ui-ux-pro-max", "frontend-design", "design-taste-frontend");
  if (stage === "functions" && mode !== "website") ids.push("api-design-principles", "supabase-postgres-best-practices");
  return ids;
}

export interface SkillRoots {
  /** AgentOS's bundled skills folder. */
  agentosSkills: string;
  /** The user's Claude skills folder. */
  claudeSkills: string;
  /** Where the skills installer keeps the real folders that `~/.claude/skills` links to. */
  agentsSkills: string;
}

export function defaultSkillRoots(): SkillRoots {
  return { agentosSkills: path.join(APP_ROOT, "skills"), claudeSkills: path.join(os.homedir(), ".claude", "skills"), agentsSkills: path.join(os.homedir(), ".agents", "skills") };
}

export interface ResolvedSkills {
  /** Absolute, realpath-resolved folders, in the order of `ids`. */
  folders: string[];
  /** Ids with no usable folder (absent, not a directory, or outside its root). */
  missing: string[];
}

function realDir(candidate: string): string | null {
  try {
    const real = fs.realpathSync(candidate);
    return fs.statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

function inside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Never throws. Duplicates collapse to one entry. */
export function resolveSkillFolders(ids: readonly string[], roots: SkillRoots = defaultSkillRoots()): ResolvedSkills {
  const searchRoots = [roots.agentosSkills, roots.claudeSkills, roots.agentsSkills].flatMap((root) => {
    const real = realDir(root);
    return real ? [real] : [];
  });
  const folders: string[] = [];
  const missing: string[] = [];
  for (const id of [...new Set(ids)]) {
    let found: string | null = null;
    if (SAFE_ID.test(id)) {
      for (const root of searchRoots) {
        const real = realDir(path.join(root, id));
        if (real && searchRoots.some((allowed) => inside(allowed, real))) {
          found = real;
          break;
        }
      }
    }
    if (found) folders.push(found);
    else missing.push(id);
  }
  return { folders, missing };
}
