import type { BotConfig } from './config.ts';
import { getGitHubDispatchToken } from './github-auth.ts';
import { extractSlugFromPR, getOpenBotPRs } from './github-pr.ts';
import { logger } from './logger.ts';
import { nextFreeSlug, slugCandidatePaths } from './slug.ts';

const CACHE_MS = 60_000;
let cache: { at: number; paths: Set<string>; prSlugs: Set<string> } | null = null;

/** Paths on master plus slugs of open bot PRs, or undefined if GitHub could not be read. */
async function loadTaken(config: BotConfig): Promise<{ paths: Set<string>; prSlugs: Set<string> } | undefined> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  try {
    const token = await getGitHubDispatchToken(config);
    const repo = config.githubRepo || 'arash-a2k/drb';
    const res = await fetch(`https://api.github.com/repos/${repo}/git/trees/master?recursive=1`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      logger.warn('Could not read the repository tree to check the page URL', { status: res.status });
      return undefined;
    }
    const data = (await res.json()) as { tree: Array<{ path: string }>; truncated?: boolean };
    if (data.truncated) {
      logger.warn('Repository tree was truncated; skipping the page URL check');
      return undefined;
    }
    const prSlugs = new Set((await getOpenBotPRs(config)).map(extractSlugFromPR).filter(Boolean));
    cache = { at: Date.now(), paths: new Set(data.tree.map((entry) => entry.path)), prSlugs };
    return cache;
  } catch (error) {
    logger.warn('Page URL check failed', { error: error instanceof Error ? error.message : String(error) });
    return undefined;
  }
}

export type SlugCheck = {
  /** Slug the page will get. */
  slug: string;
  /** The slug the bot picked from the text, when it was already taken and `slug` is the numbered one. */
  takenBase?: string;
};

/** Whether a slug is in use on master or by an open bot PR; undefined if GitHub could not be read. */
export async function isSlugTaken(config: BotConfig, slug: string): Promise<boolean | undefined> {
  const taken = await loadTaken(config);
  if (!taken) return undefined;
  return taken.prSlugs.has(slug) || slugCandidatePaths(slug).some((p) => taken.paths.has(p));
}

/** Free slug for a new page: the base slug, or base-2, base-3, ... when it is taken. */
export async function resolveNewPageSlug(config: BotConfig, baseSlug: string): Promise<SlugCheck> {
  const taken = await loadTaken(config);
  if (!taken) return { slug: baseSlug }; // the workflow still adds -2 if needed
  const isTaken = (s: string) => taken.prSlugs.has(s) || slugCandidatePaths(s).some((p) => taken.paths.has(p));
  const slug = nextFreeSlug(baseSlug, isTaken);
  return slug === baseSlug ? { slug } : { slug, takenBase: baseSlug };
}

/** Forget cached results, e.g. after a page was dispatched. */
export function clearSlugCache(): void {
  cache = null;
}
