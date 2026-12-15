import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { authorize } from "../connectors/policy";
import { watchUrl } from "../learning/youtube";
import { parseFeed, parseHackerNews } from "../today/news";
import { ytDlpPath } from "../video-ideas/transcript";

/**
 * What the stack search reads: release news, Hacker News and YouTube. Titles
 * and links only. Every source is read on its own, so one failure is named and
 * does not lose the rest.
 */

export interface SourceItem {
  title: string;
  url: string;
  source: string;
  publishedAt?: string;
}

const FEEDS = [
  { name: "JavaScript Weekly", url: "https://javascriptweekly.com/rss/" },
  { name: "React Status", url: "https://react.statuscode.com/rss/" },
  { name: "This Week in React", url: "https://thisweekinreact.com/newsletter/rss.xml" },
  { name: "Expo changelog", url: "https://expo.dev/changelog/rss.xml" },
  { name: "Next.js blog", url: "https://nextjs.org/feed.xml" },
  { name: "Electron blog", url: "https://www.electronjs.org/blog/rss.xml" },
  { name: "Astro blog", url: "https://astro.build/rss.xml" },
];

/** Public channel feeds: no key, newest videos first. */
const CHANNELS = [
  { name: "Fireship", id: "UCsBjURrPoezykLs9EqgamOA" },
  { name: "Theo - t3.gg", id: "UCbRP3c757lWg9M-U7TyEkXA" },
  { name: "Web Dev Simplified", id: "UCFbNIlppjAuEX4znoulh0Cw" },
  { name: "Traversy Media", id: "UC29ju8bIPH5as8OGnQzwJyA" },
];

const NEWS_QUERIES = ["react native", "desktop app framework", "web framework", "electron tauri"];
const PER_SOURCE = 10;
const NEWS_DAYS = 180;

const videoQueries = (year: number) => [`best mobile app tech stack ${year}`, `best web app tech stack ${year}`, `desktop app framework electron tauri ${year}`, `new web framework ${year}`];

async function text(url: string): Promise<string> {
  const response = await fetch(url, { headers: { "User-Agent": "AgentOS/0.1" }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.text();
}

const run = promisify(execFile);

/** yt-dlp's `id<TAB>title<TAB>channel` lines. Anything else is dropped. */
export function parseVideoLines(output: string): SourceItem[] {
  return output.split("\n").flatMap((line) => {
    const [id, title, channel] = line.split("\t");
    return /^[\w-]{11}$/.test(id ?? "") && title?.trim() ? [{ title: title.trim(), url: watchUrl(id), source: `YouTube: ${channel?.trim() || "unknown channel"}` }] : [];
  });
}

async function searchVideos(query: string): Promise<SourceItem[]> {
  const binary = await ytDlpPath();
  if (!binary) throw new Error("yt-dlp is not installed");
  const { stdout } = await run(binary, ["--ignore-config", "--flat-playlist", "--no-warnings", "--print", "%(id)s\t%(title)s\t%(channel)s", `ytsearch8:${query}`], { timeout: 45_000, maxBuffer: 1_000_000 });
  return parseVideoLines(stdout);
}

export interface Source {
  name: string;
  read: () => Promise<SourceItem[]>;
}

export function stackSources(now = new Date()): Source[] {
  const since = Math.floor(now.getTime() / 1000) - NEWS_DAYS * 86_400;
  const news: Source[] = [
    ...FEEDS.map((feed) => ({ name: feed.name, read: async () => parseFeed(await text(feed.url), feed.name) })),
    ...NEWS_QUERIES.map((query) => ({
      name: `Hacker News: ${query}`,
      read: async () =>
        parseHackerNews(JSON.parse(await text(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=${PER_SOURCE}&query=${encodeURIComponent(query)}&numericFilters=${encodeURIComponent(`created_at_i>${since},points>20`)}`)), true),
    })),
  ];
  // Switched off in Connectors means YouTube is not contacted at all.
  if (!authorize("youtube.search", { initiator: "person", detail: "Tech stack search" }).allowed) return news;
  return [
    ...news,
    ...CHANNELS.map((channel) => ({
      name: `YouTube: ${channel.name}`,
      read: async () => parseFeed(await text(`https://www.youtube.com/feeds/videos.xml?channel_id=${channel.id}`), `YouTube: ${channel.name}`),
    })),
    ...videoQueries(now.getFullYear()).map((query) => ({ name: `YouTube search: ${query}`, read: () => searchVideos(query) })),
  ];
}

export async function readSources(sources: readonly Source[]): Promise<{ items: SourceItem[]; failed: string[] }> {
  const settled = await Promise.allSettled(sources.map((source) => source.read()));
  const items = new Map<string, SourceItem>();
  const failed: string[] = [];
  settled.forEach((result, index) => {
    if (result.status === "rejected") failed.push(sources[index].name);
    else for (const item of result.value.slice(0, PER_SOURCE)) if (!items.has(item.url)) items.set(item.url, { title: item.title.slice(0, 300), url: item.url, source: item.source, publishedAt: item.publishedAt });
  });
  return { items: [...items.values()], failed };
}
