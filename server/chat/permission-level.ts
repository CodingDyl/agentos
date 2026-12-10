import fs from "node:fs";
import path from "node:path";
import { ChatPermissionLevelSchema, type ChatPermissionLevel } from "../../shared/chat-types";
import { uiStateDir } from "../agentos/session-store";

/**
 * The operator's choice of how much a chat does without asking. One setting
 * for every chat, and so for Jarvis, who works through one. Held beside the
 * other preferences in the UI state directory.
 */

export const DEFAULT_PERMISSION_LEVEL: ChatPermissionLevel = "cautious";

function settingsFile(): string {
  return path.join(uiStateDir(), "chat-permissions.json");
}

export function permissionLevel(): ChatPermissionLevel {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsFile(), "utf8")) as { level?: unknown };
    const level = ChatPermissionLevelSchema.safeParse(parsed.level);
    return level.success ? level.data : DEFAULT_PERMISSION_LEVEL;
  } catch {
    return DEFAULT_PERMISSION_LEVEL;
  }
}

export function setPermissionLevel(level: ChatPermissionLevel): void {
  fs.mkdirSync(uiStateDir(), { recursive: true });
  const target = settingsFile();
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify({ level }, null, 2), "utf8");
  fs.renameSync(temporary, target);
}
