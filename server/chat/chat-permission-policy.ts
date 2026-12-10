import path from "node:path";
import type { ChatPermissionLevel } from "../../shared/chat-types";
import { describeGatedAction, gatedReason } from "./confirmed-actions";

/** Matches `AGENTOS_TOOL_PREFIX` in agentos-tools.ts, kept here so the policy loads no SDK. */
const AGENTOS_TOOL_PREFIX = "mcp__agentos__";

/**
 * What a chat may do without asking, and what it must stop and ask about.
 *
 * The operator chose "full access, approve risky": read anything, change the
 * AgentOS project freely, and ask before anything that deletes, pushes,
 * installs, touches a secret, or reaches outside the project.
 *
 * The operator sets how much is asked about, in three levels:
 *
 * - `ask` is an allowlist, deliberately. A denylist of dangerous commands is
 *   a list of the ways someone already thought of; anything this does not
 *   recognise as only looking is asked about.
 * - `cautious` trades some of that for fewer prompts, at the operator's
 *   request: a command runs unless it is on the list of risky or unusual
 *   ones (deletes, installs, pushes, system changes, scripts that can't be
 *   read in advance, credentials). The other rules are the same.
 * - `full` asks about nothing.
 *
 * A caller that names no level gets `ask`, the strictest.
 */

export type PolicyDecision = { decision: "allow" } | { decision: "ask"; reason: string };

export interface PolicyContext {
  /** The chat's own folder (the assistant's), where edits are routine. */
  projectRoot: string;
  /**
   * A one-shot request for text (a rewrite, a summary): the agent may use no
   * tool at all. Every tool call is put to the operator's `requestApproval`,
   * which such a caller answers "no" to, so nothing is read, run or written.
   */
  textOnly?: boolean;
  /** The operator's permission level. Absent means `ask`. */
  level?: ChatPermissionLevel;
}

const ALLOW: PolicyDecision = { decision: "allow" };
const ask = (reason: string): PolicyDecision => ({ decision: "ask", reason });

/**
 * For a text-only request, the verdict on every tool call: not allowed.
 * Adapters check this before the ordinary rules, so reading a file is no
 * more allowed than running a command.
 */
export function textOnlyVerdict(context: PolicyContext): PolicyDecision | undefined {
  return context.textOnly ? ask("This request is for text only: no tools are allowed.") : undefined;
}

/** Tools that only look. */
const READ_ONLY_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "NotebookRead",
  "WebSearch",
  "WebFetch",
  "TodoWrite",
  "BashOutput",
  "TaskOutput",
  "ExitPlanMode",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
]);

/** Tools that hand work to a sub-agent or a skill, whose own tool calls come back through this policy. */
const DELEGATING_TOOLS = new Set(["Task", "Agent", "Skill"]);

/** Tools that write one file, named by `file_path` or `notebook_path`. */
const FILE_WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/**
 * Files whose contents are credentials. Reading one is asked about even
 * though reading is otherwise free: the risk is not the read but what a
 * hijacked prompt does with the result.
 */
const SECRET_PATH =
  /(^|[\\/])(\.env(\.[^\\/]*)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa|dsa)(\.pub)?|credentials(\.json)?|\.git-credentials)$|[\\/]\.(ssh|aws|gnupg|kube|docker)[\\/]|[\\/]Keychains?[\\/]/i;

export function isSecretPath(file: string): boolean {
  return SECRET_PATH.test(file);
}

function isInside(root: string, file: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(root, file));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/**
 * Commands that only read, by first word. Subcommands are checked separately
 * for the few programs that can also write (git, npm).
 */
const READ_ONLY_COMMANDS = new Set([
  "ls", "pwd", "cat", "head", "tail", "wc", "grep", "rg", "find", "fd", "file", "stat", "du", "df",
  "echo", "printf", "which", "whoami", "date", "uname", "sort", "cut", "tr", "diff", "jq",
  "basename", "dirname", "realpath", "true",
]);

/**
 * Flags that turn an otherwise read-only program into one that writes a file
 * or runs another program. Not on the list at all, for the same reason:
 * `env`, `xargs`, `uniq` (its second argument is an output file), `tree -o`.
 */
const UNSAFE_FLAGS: Record<string, RegExp> = {
  find: /\s-(delete|exec|execdir|ok|okdir|fprint\w*|fls)\b/,
  fd: /\s(-x|-X|--exec|--exec-batch)\b/,
  rg: /\s--pre\b/,
  sort: /\s(-o\b|--output)/,
  git: /\s--output\b|\s--ext-diff\b/,
};

const READ_ONLY_GIT = new Set(["status", "diff", "log", "show", "branch", "rev-parse", "ls-files", "blame", "remote", "describe", "shortlog", "grep"]);

/** npm scripts that check rather than change. `npm run <anything>` is not this. */
const READ_ONLY_NPM_SCRIPTS = new Set(["lint", "typecheck", "test", "build"]);

const READ_ONLY_NPX = new Set(["tsc", "eslint", "vitest", "prettier"]);

/** A word that means "this runs something else", which the first-word check cannot see into. */
const ESCAPES = /\$\(|`|<\(|>\(/;

/** Any redirection that writes a file. `2>&1` and `> /dev/null` write nothing anyone keeps. */
function writesAFile(command: string): boolean {
  const stripped = command.replace(/\d?>&\d/g, "").replace(/\d?>>?\s*\/dev\/null/g, "");
  return /(^|[^<])>/.test(stripped);
}

function segmentIsReadOnly(segment: string): boolean {
  const words = segment.trim().split(/\s+/).filter(Boolean);
  // Leading `VAR=value` assignments change the environment of what follows, not what it is.
  while (words.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();

  const [program, sub, third] = words;
  if (!program) return true;
  if (UNSAFE_FLAGS[program]?.test(` ${words.slice(1).join(" ")}`)) return false;

  if (program === "git") return sub !== undefined && READ_ONLY_GIT.has(sub) && !(sub === "branch" && /\s-[dDmM]\b/.test(segment)) && !(sub === "remote" && third !== undefined && third !== "-v");
  if (program === "npm") return (sub === "test" || (sub === "run" && third !== undefined && READ_ONLY_NPM_SCRIPTS.has(third)) || sub === "ls" || sub === "view");
  if (program === "npx") return sub !== undefined && READ_ONLY_NPX.has(sub) && !/\s--(fix|write)\b/.test(segment);
  if (program === "node") return sub === "--version" || sub === "-v";

  return READ_ONLY_COMMANDS.has(program);
}

/** Programs a cautious chat asks about, and why, as the end of "Runs X, which …". */
const RISKY_PROGRAMS = new Map<string, string>();
for (const [why, programs] of [
  ["deletes files", "rm rmdir shred unlink trash truncate"],
  ["moves or renames files", "mv"],
  ["changes the system or other programs", "sudo su doas chmod chown chgrp kill killall pkill shutdown reboot launchctl crontab defaults diskutil dd mkfs mount umount security networksetup systemsetup"],
  ["reaches another machine", "ssh scp sftp rsync nc ncat telnet ftp wget"],
  ["installs software", "brew pip pip3 pipx uv gem yarn pnpm bun cargo apt apt-get port"],
  ["runs a script that can't be checked in advance", "sh bash zsh fish eval exec source . python python3 node ruby perl php deno tsx osascript"],
  ["acts outside this machine", "gh vercel supabase docker kubectl terraform aws gcloud heroku fly psql mysql mongosh redis-cli"],
] as const) {
  for (const program of programs.split(" ")) RISKY_PROGRAMS.set(program, why);
}

/** Words that run the program named after them, so every word after one is checked. */
const RUNS_ANOTHER = new Set(["xargs", "env", "nohup", "time", "command", "builtin", "nice", "watch"]);
/** Shell keywords that can stand in front of a command. */
const SHELL_KEYWORDS = new Set(["do", "then", "else", "elif", "if", "while", "until", "!", "{"]);

const RISKY_GIT = new Set(["push", "reset", "rebase", "clean", "filter-branch", "restore", "config", "gc", "prune", "worktree", "submodule"]);
const ORDINARY_NPM = new Set(["test", "run", "start", "ls", "view", "outdated", "why", "ping"]);
const ORDINARY_NPX = new Set([...READ_ONLY_NPX, "playwright", "vite"]);
/** curl flags that send data, write a file or read its options from one. */
const CURL_WRITES = /\s(-X|--request|-d|--data\S*|--json|-F|--form\S*|-T|--upload-file|-o|-O|--output|--remote-name\S*|-K|--config)\b/;

/** Why a cautious chat asks about one piece of a command, or undefined when it is ordinary. */
function riskOfSegment(segment: string): string | undefined {
  const words = segment.trim().split(/\s+/).filter(Boolean);
  while (words.length > 0 && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]) || SHELL_KEYWORDS.has(words[0]))) words.shift();
  if (words.length === 0) return undefined;

  const name = (word: string) => word.split("/").pop() ?? word;
  const program = name(words[0]);
  const [, sub, third] = words;
  const rest = ` ${words.slice(1).join(" ")}`;

  if (RUNS_ANOTHER.has(program)) {
    const hidden = words.slice(1).map(name).find((word) => RISKY_PROGRAMS.has(word));
    return hidden ? `Runs ${hidden}, which ${RISKY_PROGRAMS.get(hidden)}.` : undefined;
  }
  const risky = RISKY_PROGRAMS.get(program);
  if (risky) {
    if ((program === "node" || program === "python" || program === "python3") && (sub === "--version" || sub === "-v" || sub === "-V") && third === undefined) return undefined;
    return `Runs ${program}, which ${risky}.`;
  }
  if (UNSAFE_FLAGS[program]?.test(rest)) return `Runs ${program} with a flag that deletes, writes or runs something else.`;

  if (program === "git") {
    if (sub !== undefined && RISKY_GIT.has(sub)) return `Runs git ${sub}, which rewrites or sends your work.`;
    if (sub === "branch" && /\s-[dDmM]\b/.test(rest)) return "Deletes or renames a git branch.";
    if (sub === "checkout" && /\s(--|\.)(\s|$)/.test(rest)) return "Discards changes to files with git checkout.";
    if (sub === "stash" && (third === "drop" || third === "clear")) return "Throws away stashed work.";
    if (sub === "tag" && /\s-d\b/.test(rest)) return "Deletes a git tag.";
    if (sub === "remote" && third !== undefined && third !== "-v") return "Changes where git sends your work.";
    if (/\s--amend\b/.test(rest)) return "Rewrites the last commit.";
    return undefined;
  }
  if (program === "npm") return sub !== undefined && ORDINARY_NPM.has(sub) ? undefined : `Runs npm ${sub ?? ""}, which installs or publishes software.`.replace("  ", " ");
  if (program === "npx") return sub !== undefined && ORDINARY_NPX.has(sub) ? undefined : "Runs a package with npx, which can download and run new software.";
  if (program === "curl") return CURL_WRITES.test(rest) ? "Sends data or writes a file with curl." : undefined;
  if (program === "sqlite3") return /\s-readonly\b/.test(rest) ? undefined : "Opens a database with sqlite3 in a way that can change it.";
  return undefined;
}

const stripQuoted = (command: string) => command.replace(/'[^']*'|"[^"]*"/g, '""');

/** A redirect a cautious chat lets through: nothing kept, a temp file, or a file in the folder it is working in. */
function redirectIsOrdinary(command: string): boolean {
  const bare = stripQuoted(command).replace(/\d?>&\d/g, "");
  const moves = /(^|[\s;&|])(cd|pushd)\s/.test(bare);
  for (const match of bare.matchAll(/(?<!<)>>?\s*([^\s;&|<>()]*)/g)) {
    const target = match[1];
    if (target === "/dev/null" || /^\/(private\/)?tmp\//.test(target)) continue;
    if (!target || moves || /^[/~$]/.test(target) || target.split("/").includes("..")) return false;
  }
  return true;
}

/**
 * The cautious level: a command runs unless a piece of it is risky or
 * unusual. Every piece of a pipeline, chain or `$(…)` is looked at.
 */
function classifyCautious(command: string): PolicyDecision {
  const secret = command.split(/[\s'"=<>;|&()]+/).find((word) => word && isSecretPath(word));
  if (secret) return ask("Touches a file that holds credentials.");
  if (!redirectIsOrdinary(command)) return ask("Writes a file outside the folder it is working in, through a shell redirect.");
  for (const segment of command.split(/&&|\|\||;|\||\n|\$\(|`|\(|\)/)) {
    const risk = riskOfSegment(segment);
    if (risk) return ask(risk);
  }
  return ALLOW;
}

export function classifyBashCommand(command: string, level: ChatPermissionLevel = "ask"): PolicyDecision {
  const trimmed = command.trim();
  if (!trimmed || level === "full") return ALLOW;
  if (level === "cautious") return classifyCautious(trimmed);

  if (/(^|[\s;&|])sudo\b/.test(trimmed)) return ask("Runs a command as administrator (sudo).");
  if (ESCAPES.test(trimmed)) return ask("Runs a command built from another command's output, which can't be checked in advance.");
  if (writesAFile(trimmed)) return ask("Writes a file through a shell redirect.");

  // Every piece of a pipeline or chain has to be safe on its own.
  const segments = trimmed.split(/&&|\|\||;|\||\n/);
  const unsafe = segments.find((segment) => !segmentIsReadOnly(segment));
  if (unsafe !== undefined) {
    const program = unsafe.trim().split(/\s+/)[0] ?? "";
    return ask(`Runs ${program}, which isn't on the read-only list.`);
  }

  return ALLOW;
}

function filePathOf(input: Record<string, unknown>): string | undefined {
  const value = input.file_path ?? input.notebook_path ?? input.path;
  return typeof value === "string" ? value : undefined;
}

/** AgentOS's own tools that only look. Kept in step with their `readOnlyHint` by a test. */
export const AGENTOS_READ_TOOLS = new Set([
  "today_agenda",
  "list_calendar_events",
  "search_memory",
  "read_note",
  "list_projects",
  "list_tasks",
  "check_mail",
  "read_email",
  "overdue_invoices",
  "list_specialists",
  "list_connected_apps",
  "find_app_actions",
]);

/** The tool that calls any AgentOS route (agentos-tools.ts). */
const AGENTOS_REQUEST_TOOL = `${AGENTOS_TOOL_PREFIX}agentos_request`;

export function decideToolUse(toolName: string, input: Record<string, unknown>, context: PolicyContext): PolicyDecision {
  const level = context.level ?? "ask";
  if (level === "full") return ALLOW;

  if (READ_ONLY_TOOLS.has(toolName)) {
    const file = filePathOf(input);
    if (file && isSecretPath(file)) return ask("Reads a file that holds credentials.");
    return ALLOW;
  }

  if (DELEGATING_TOOLS.has(toolName)) return ALLOW;

  if (FILE_WRITE_TOOLS.has(toolName)) {
    const named = filePathOf(input);
    if (!named) return ask("Writes a file it didn't name.");
    // Relative paths are relative to the chat's working directory, the project.
    const file = path.resolve(context.projectRoot, named);
    if (isSecretPath(file)) return ask("Changes a file that holds credentials.");
    if (!isInside(context.projectRoot, file)) return ask("Changes a file outside the assistant's folder.");
    if (isInside(path.join(context.projectRoot, ".git"), file)) return ask("Changes git's own records directly.");
    return ALLOW;
  }

  if (toolName === "Bash") {
    const command = typeof input.command === "string" ? input.command : "";
    return classifyBashCommand(command, level);
  }

  // Stops a background command this chat started: undoing its own work.
  if (toolName === "KillShell" || toolName === "KillBash" || toolName === "TaskStop") return ALLOW;

  // AgentOS's own tools (agentos-tools.ts) that send or spend ask every time,
  // and the tool checks the OK on the server (confirmed-actions.ts).
  const gated = gatedReason(toolName);
  if (gated) return ask(gated);

  // Any AgentOS route: looking is free, a change is asked about.
  if (toolName === AGENTOS_REQUEST_TOOL) {
    return String(input.method ?? "GET").toUpperCase() === "GET" ? ALLOW : ask("Changes something in AgentOS through its API. Check the route and what it sends.");
  }

  // The rest read, add tasks and notes, save drafts and start Operator runs.
  // None sends, deletes or spends, so only the ask-everything level asks.
  if (toolName.startsWith(AGENTOS_TOOL_PREFIX)) {
    if (level === "ask" && !AGENTOS_READ_TOOLS.has(toolName.slice(AGENTOS_TOOL_PREFIX.length))) return ask("Changes something in AgentOS. You chose to be asked about everything.");
    return ALLOW;
  }

  if (toolName.startsWith("mcp__")) return ask("Uses an external connector, which can act outside this machine.");

  return ask(`Uses ${toolName}, which AgentOS doesn't recognise as safe.`);
}

/** The verdict on one Claude tool call: refused outright for a text-only request, the ordinary rules otherwise. */
export function decideChatToolUse(toolName: string, input: Record<string, unknown>, context: PolicyContext): PolicyDecision {
  return textOnlyVerdict(context) ?? decideToolUse(toolName, input, context);
}

/** One line for the screen: the command, the file, or the query. */
export function summariseToolInput(toolName: string, input: Record<string, unknown>): string {
  const gated = describeGatedAction(toolName, input);
  if (gated) return gated.summary.length > 160 ? `${gated.summary.slice(0, 157)}…` : gated.summary;

  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = input[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return undefined;
  };

  if (toolName === AGENTOS_REQUEST_TOOL) return `${String(input.method ?? "GET").toUpperCase()} ${String(input.route ?? "")}`.slice(0, 160);

  const detail =
    toolName === "Bash"
      ? pick("command")
      : pick("file_path", "notebook_path", "path", "pattern", "url", "query", "description", "prompt", "skill", "title", "note", "subject", "request", "threadId", "id", "project");

  const line = (detail ?? "").split("\n")[0] ?? "";
  return line.length > 160 ? `${line.slice(0, 157)}…` : line;
}

/**
 * A file change, from an agent that names files rather than tools (Codex).
 * Every file has to pass on its own; one outside the project is enough to ask.
 */
export function decideFileChanges(paths: readonly string[], context: PolicyContext): PolicyDecision {
  if (context.level === "full") return ALLOW;
  if (paths.length === 0) return ask("Changes files it didn't name.");
  for (const file of paths) {
    const verdict = decideToolUse("Edit", { file_path: file }, context);
    if (verdict.decision === "ask") return verdict;
  }
  return ALLOW;
}

/** What an ACP agent (Gemini CLI, Hermes) says it is about to do. */
export interface AcpToolCall {
  kind?: string | null;
  title?: string | null;
  locations?: ReadonlyArray<{ path: string }> | null;
  rawInput?: unknown;
}

function commandOf(rawInput: unknown): string | undefined {
  if (!rawInput || typeof rawInput !== "object") return undefined;
  const input = rawInput as Record<string, unknown>;
  const value = input.command ?? input.cmd ?? input.script;
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((part) => typeof part === "string")) return value.join(" ");
  return undefined;
}

/**
 * The same rules, read from ACP's tool kinds. Deleting and moving always ask:
 * the operator listed deleting as risky in itself, and a move is a delete of
 * the old path.
 */
export function decideAcpToolCall(call: AcpToolCall, context: PolicyContext): PolicyDecision {
  if (context.level === "full") return ALLOW;
  const paths = (call.locations ?? []).map((location) => location.path).filter(Boolean);

  switch (call.kind) {
    case "read":
    case "search":
    case "fetch":
    case "think":
      if (paths.some(isSecretPath)) return ask("Reads a file that holds credentials.");
      return ALLOW;
    case "edit":
      return decideFileChanges(paths, context);
    case "delete":
      return ask("Deletes files.");
    case "move":
      return ask("Moves or renames files.");
    case "execute": {
      const command = commandOf(call.rawInput);
      return command === undefined ? ask("Runs a command it didn't show.") : classifyBashCommand(command, context.level);
    }
    default:
      return ask(`Uses ${call.title ?? call.kind ?? "a tool"}, which AgentOS doesn't recognise as safe.`);
  }
}
