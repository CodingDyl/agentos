import {
  Bookmark,
  BookOpen,
  Briefcase,
  GraduationCap,
  Compass,
  Gauge,
  Images,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  Music,
  PackageCheck,
  Network,
  Orbit,
  Plug,
  SquareTerminal,
  Target,
  Wallet,
  Rocket,
} from "lucide-react";
import type { AppShellNavigationItem } from "@/components/os";

/**
 * Primary navigation, shared by every AgentOS screen.
 *
 * ```text
 * Home · Dashboard · Inbox
 * BUSINESS    Business · Traction · Finance
 * WORK        Workspaces · Delivery · Creative · Taste Vault · Operator
 * MEMORY      HUB · Memory · Knowledge
 * OPERATIONS  Operations · Automations · Connectors · Activity
 *             Music and Compass stay in the quiet footer
 * ```
 *
 * The structure is specified in DESIGN.md, Navigation. Home is `/`: the
 * orb and the live call. Dashboard is the old Today screen, now at
 * `/dashboard`. HUB is the
 * old Learning tab: same `/learning` route.
 */
export const navigationItems: AppShellNavigationItem[] = [
  { label: "Home", href: "/", icon: Orbit, section: "primary" },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, section: "primary" },
  { label: "Inbox", href: "/inbox", icon: Inbox, section: "primary" },
  { label: "Business", href: "/business", icon: Briefcase, section: "business" },
  { label: "Traction", href: "/traction", icon: Target, section: "business" },
  { label: "Finance", href: "/finance", icon: Wallet, section: "business" },
  { label: "Workspaces", href: "/workspaces", icon: LayoutGrid, section: "work" },
  { label: "Delivery", href: "/delivery", icon: PackageCheck, section: "work" },
  { label: "Startups", href: "/startups", icon: Rocket, section: "work" },
  { label: "Creative", href: "/designs", icon: Images, section: "work" },
  { label: "Taste Vault", href: "/taste", icon: Bookmark, section: "work" },
  { label: "Operator", href: "/operator", icon: SquareTerminal, section: "work" },
  { label: "HUB", href: "/learning", icon: GraduationCap, section: "memory" },
  { label: "Memory", href: "/memory", icon: Network, section: "memory" },
  { label: "Knowledge", href: "/knowledge", icon: BookOpen, section: "memory" },
  { label: "Operations", href: "/operations", icon: Gauge, section: "operations" },
  { label: "Connectors", href: "/connectors", icon: Plug, section: "operations" },
  { label: "Music", href: "/music", icon: Music, section: "footer" },
  { label: "Compass", href: "/compass", icon: Compass, section: "footer" },
];
