import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { FolderInspection, FolderList } from "../../shared/project-start-types";
import type { ProjectKind } from "../../shared/tech-stack-types";
import { agentOSRoot } from "../agentos/filesystem";
import { hasOwnGit } from "../agentos/git";
import { ProjectFolderError, resolveProjectsRoot } from "../operator/project-folder";
import { StartError } from "./store";

/** Finding and reading a folder that already holds a project. Read-only: an import never changes the folder. */

const within = (parent: string, child: string) => child === parent || child.startsWith(`${parent}${path.sep}`);
const real = (target: string) => fs.realpath(target).catch(() => target);

/**
 * The real path of a folder the owner named. Only folders in their home or on
 * a connected drive: never a system folder, the home folder itself, a hidden
 * folder such as ~/.ssh, or the vault.
 */
export async function resolveImportFolder(input: string): Promise<string> {
  const wanted = input.trim().replace(/^~(?=\/|$)/, os.homedir());
  if (!path.isAbsolute(wanted)) throw new StartError("Give the full path, for example /Users/you/Developer/my-app.");
  let folder: string;
  try {
    folder = await fs.realpath(wanted);
    if (!(await fs.stat(folder)).isDirectory()) throw new StartError("That is a file, not a folder.");
  } catch (error) {
    if (error instanceof StartError) throw error;
    throw new StartError("That folder is not there. If it is on a drive, connect the drive.", 404);
  }

  const roots = [await real(os.homedir()), "/Volumes"];
  try {
    roots.push(await resolveProjectsRoot());
  } catch {
    // No projects folder is set: the other two still apply.
  }
  const root = roots.find((entry) => within(entry, folder) && entry !== folder);
  if (!root || path.relative(root, folder).split(path.sep).some((part) => part.startsWith("."))) {
    throw new StartError("Choose a project folder in your home folder or on a connected drive.");
  }
  const vault = await real(agentOSRoot());
  if (within(vault, folder) || within(folder, vault)) throw new StartError("That is the AgentOS vault. Choose the folder that holds the project's code.");
  return folder;
}

export async function listFolders(): Promise<FolderList> {
  let root: string;
  try {
    root = await resolveProjectsRoot();
  } catch (error) {
    return { folders: [], problem: error instanceof ProjectFolderError ? error.message : "The projects folder could not be read." };
  }
  const entries = await fs.readdir(root, { withFileTypes: true });
  return {
    root,
    folders: entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules")
      .map((entry) => ({ name: entry.name, path: path.join(root, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Package → its name, and the kind it gives away. The first match with a kind decides. */
const PACKAGES: readonly { id: string; label: string; kind?: ProjectKind }[] = [
  { id: "electron", label: "Electron", kind: "software" },
  { id: "@tauri-apps/cli", label: "Tauri", kind: "software" },
  { id: "@tauri-apps/api", label: "Tauri", kind: "software" },
  { id: "expo", label: "Expo", kind: "app" },
  { id: "react-native", label: "React Native", kind: "app" },
  { id: "next", label: "Next.js", kind: "website" },
  { id: "astro", label: "Astro", kind: "website" },
  { id: "@tanstack/react-start", label: "TanStack Start", kind: "website" },
  { id: "nuxt", label: "Nuxt", kind: "website" },
  { id: "@sveltejs/kit", label: "SvelteKit", kind: "website" },
  { id: "vite", label: "Vite", kind: "website" },
  { id: "react", label: "React" },
  { id: "vue", label: "Vue" },
  { id: "svelte", label: "Svelte" },
  { id: "express", label: "Express" },
  { id: "tailwindcss", label: "Tailwind CSS" },
  { id: "@supabase/supabase-js", label: "Supabase" },
  { id: "convex", label: "Convex" },
  { id: "drizzle-orm", label: "Drizzle" },
  { id: "prisma", label: "Prisma" },
  { id: "typescript", label: "TypeScript" },
];

const asRecord = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

export async function inspectFolder(folder: string): Promise<Omit<FolderInspection, "workspace">> {
  const names = new Set(await fs.readdir(folder));
  let manifest: Record<string, unknown> = {};
  try {
    manifest = asRecord(JSON.parse(await fs.readFile(path.join(folder, "package.json"), "utf8")));
  } catch {
    // No readable package.json: the other files below still say something.
  }
  const packages = { ...asRecord(manifest.dependencies), ...asRecord(manifest.devDependencies) };
  const matched = PACKAGES.filter((entry) => entry.id in packages);
  const tech = matched.map((entry) => entry.label);
  let kind = matched.find((entry) => entry.kind)?.kind;

  if (names.has("pubspec.yaml")) {
    tech.push("Flutter");
    kind ??= "app";
  }
  if (names.has("Package.swift") || [...names].some((name) => name.endsWith(".xcodeproj"))) {
    tech.push("Swift");
    kind ??= "app";
  }
  if (names.has("Cargo.toml")) tech.push("Rust");
  if (names.has("pyproject.toml") || names.has("requirements.txt")) tech.push("Python");
  if (names.has("go.mod")) tech.push("Go");
  if (names.has("index.html") && tech.length === 0) {
    tech.push("HTML");
    kind = "website";
  }

  return {
    path: folder,
    name: path.basename(folder),
    description: typeof manifest.description === "string" && manifest.description.trim() ? manifest.description.trim().slice(0, 500) : undefined,
    isGit: await hasOwnGit(folder),
    kind,
    tech: [...new Set(tech)],
  };
}
