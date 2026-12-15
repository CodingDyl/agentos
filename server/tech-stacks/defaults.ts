import type { StackInput } from "../../shared/tech-stack-types";

/**
 * The stacks AgentOS starts with, checked against the npm registry on
 * 2026-12-15. Only majors are named: the job that sets a project up installs
 * the current stable release. After the first edit the library lives in its
 * own file and this list is no longer read.
 */
export const DEFAULTS_CHECKED_AT = "2026-12-15T00:00:00.000Z";

export const DEFAULT_STACKS: readonly (StackInput & { id: string; isDefault: boolean })[] = [
  {
    id: "app-expo",
    isDefault: true,
    kind: "app",
    group: "One codebase, iOS and Android",
    name: "Expo + Supabase",
    summary: "One TypeScript codebase for both stores, with login, database and file storage ready. The safe choice for most apps.",
    parts: [
      { role: "Framework", choice: "Expo SDK 58 (React Native)" },
      { role: "Navigation", choice: "Expo Router" },
      { role: "Styling", choice: "NativeWind 4" },
      { role: "Backend", choice: "Supabase (Postgres, auth, storage)" },
      { role: "Server data", choice: "TanStack Query 5" },
      { role: "Builds and updates", choice: "EAS Build and EAS Update" },
    ],
  },
  {
    id: "app-expo-convex",
    isDefault: false,
    kind: "app",
    group: "One codebase, iOS and Android",
    name: "Expo + Convex",
    summary: "The same Expo app with a backend that updates every screen live. Good for chat, shared lists and collaboration.",
    parts: [
      { role: "Framework", choice: "Expo SDK 58 (React Native)" },
      { role: "Navigation", choice: "Expo Router" },
      { role: "Styling", choice: "Uniwind" },
      { role: "Backend", choice: "Convex (live database and functions)" },
      { role: "Auth", choice: "Better Auth" },
      { role: "Builds and updates", choice: "EAS Build and EAS Update" },
    ],
  },
  {
    id: "app-swiftui",
    isDefault: false,
    kind: "app",
    group: "Apple only",
    name: "SwiftUI",
    summary: "Native iPhone and iPad. Best for widgets, Live Activities and the newest iOS features. No Android version.",
    parts: [
      { role: "Language", choice: "Swift" },
      { role: "Interface", choice: "SwiftUI" },
      { role: "Local data", choice: "SwiftData" },
      { role: "Backend", choice: "Supabase Swift client, when one is needed" },
      { role: "Tests", choice: "Swift Testing" },
    ],
  },
  {
    id: "website-next",
    isDefault: true,
    kind: "website",
    group: "Sites and web apps",
    name: "Next.js + Supabase",
    summary: "Marketing pages, logins, admin portals and bookings in one project. The website build flow uses this one.",
    parts: [
      { role: "Framework", choice: "Next.js 16 (App Router)" },
      { role: "Styling", choice: "Tailwind CSS 4" },
      { role: "Components", choice: "shadcn/ui" },
      { role: "Backend", choice: "Supabase (Postgres, auth, storage)" },
      { role: "Hosting", choice: "Vercel" },
    ],
  },
  {
    id: "website-astro",
    isDefault: false,
    kind: "website",
    group: "Content sites",
    name: "Astro",
    summary: "Very fast pages that are mostly text and pictures: company sites, blogs, documentation.",
    parts: [
      { role: "Framework", choice: "Astro 7" },
      { role: "Styling", choice: "Tailwind CSS 4" },
      { role: "Content", choice: "Markdown content collections" },
      { role: "Hosting", choice: "Vercel" },
    ],
  },
  {
    id: "website-tanstack",
    isDefault: false,
    kind: "website",
    group: "Sites and web apps",
    name: "TanStack Start",
    summary: "For web apps with many filters, tables and dashboards. Typed from address bar to database, and runs on any host.",
    parts: [
      { role: "Framework", choice: "TanStack Start 1" },
      { role: "Styling", choice: "Tailwind CSS 4" },
      { role: "Components", choice: "shadcn/ui" },
      { role: "Database", choice: "Postgres with Drizzle ORM" },
      { role: "Auth", choice: "Better Auth" },
    ],
  },
  {
    id: "software-electron",
    isDefault: true,
    kind: "software",
    group: "Web technology",
    name: "Electron",
    summary: "All TypeScript, and looks the same on every computer. Bigger downloads, fewest surprises.",
    parts: [
      { role: "Shell", choice: "Electron 45" },
      { role: "Build", choice: "electron-vite" },
      { role: "Interface", choice: "React 19 with Tailwind CSS 4" },
      { role: "Local data", choice: "SQLite (better-sqlite3)" },
      { role: "Installers and updates", choice: "electron-builder" },
    ],
  },
  {
    id: "software-tauri",
    isDefault: false,
    kind: "software",
    group: "Web technology",
    name: "Tauri",
    summary: "Small, light apps with strict permissions. System work is written in Rust. AgentOS itself is built this way.",
    parts: [
      { role: "Shell", choice: "Tauri 2" },
      { role: "Interface", choice: "React 19 with Vite 8 and Tailwind CSS 4" },
      { role: "System code", choice: "Rust" },
      { role: "Local data", choice: "SQLite (Tauri SQL plugin)" },
      { role: "Installers and updates", choice: "Tauri bundler and updater" },
    ],
  },
  {
    id: "software-mac",
    isDefault: false,
    kind: "software",
    group: "Mac only",
    name: "SwiftUI for Mac",
    summary: "A true Mac app: menu bar, shortcuts and system features. No Windows or Linux version.",
    parts: [
      { role: "Language", choice: "Swift" },
      { role: "Interface", choice: "SwiftUI with AppKit where needed" },
      { role: "Local data", choice: "SwiftData" },
      { role: "Updates", choice: "Sparkle" },
    ],
  },
];
