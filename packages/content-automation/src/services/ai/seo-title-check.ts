import { supportedLanguages, type Language, type PageContentDraft } from '../../shared/types.ts';
import type { TakenSearch } from '../../shared/search-registry.ts';
import { searchTargetsForSlug } from '../../shared/seo-targets.ts';
import { seoOverlapCheckSchema, seoTitleFixSchema } from './ai-schemas.ts';
import { assertPublishable } from './content-guards.ts';
import { SEO_TITLE_MAX, loadPrompt, runAiStep, type AiModelClient, type Logger } from './orchestrator.ts';

type Overlap = { page: string; reason: string };

export type SeoTitleCheckInput = {
  slug: string;
  /** Persian URL of the page, e.g. /fa/treatments/dental-services. */
  url: string;
  content: PageContentDraft;
  takenSearches: TakenSearch[];
};

export type SeoTitleCheckResult = {
  /** New titles per language when the original competed with another page; undefined when it was fine. */
  newSeoTitle?: Record<Language, string>;
  /** Pages the original title competed with, e.g. "/fa/treatments/dental-laminates". */
  conflicts: string[];
  /** Pages the new title still competes with after the fix; shown to the clinician as a warning. */
  unresolved: string[];
};

const SUPERLATIVE = /بهترین|\bbest\b|лучш/i;

function pageSummary(input: SeoTitleCheckInput, seoTitle: string) {
  return {
    url: input.url,
    title: input.content.title,
    seoTitle,
    seoDescription: input.content.seoDescription,
    intro: input.content.intro,
    headings: input.content.sections.map((section) => section.title),
  };
}

async function findOverlaps(
  client: AiModelClient,
  input: SeoTitleCheckInput,
  seoTitle: string,
  maxRetries: number,
  logger?: Logger,
): Promise<Overlap[]> {
  const known = new Set(input.takenSearches.map((taken) => taken.page));
  const output = await runAiStep<{ overlaps: Overlap[] }>(
    client,
    {
      task: 'seo-overlap-check',
      prompt: loadPrompt('seo-overlap-check.md'),
      schema: seoOverlapCheckSchema,
      input: { newPage: pageSummary(input, seoTitle), takenSearches: input.takenSearches },
    },
    (result) => {
      if (!Array.isArray(result.overlaps)) throw new Error('Overlap check output requires overlaps[]');
      // Only pages that exist count; anything else is the model inventing a page.
      return { overlaps: result.overlaps.filter((overlap) => known.has(overlap.page)) };
    },
    maxRetries,
    logger,
  );
  return output.overlaps;
}

function validateFixedTitles(output: { seoTitle: Record<Language, string> }): { seoTitle: Record<Language, string> } {
  const seoTitle = {} as Record<Language, string>;
  for (const lang of supportedLanguages) {
    const title = typeof output.seoTitle?.[lang] === 'string' ? output.seoTitle[lang].trim() : '';
    if (!title) throw new Error(`New ${lang} seoTitle is empty`);
    if (title.length >= SEO_TITLE_MAX) {
      throw new Error(`New ${lang} seoTitle is ${title.length} characters; it must be under ${SEO_TITLE_MAX}`);
    }
    if (SUPERLATIVE.test(title)) throw new Error(`New ${lang} seoTitle must not contain a superlative such as بهترین / best`);
    seoTitle[lang] = title;
  }
  assertPublishable(Object.values(seoTitle), 'New seoTitle');
  return { seoTitle };
}

/**
 * Makes sure a page's SEO title does not aim at a search another page of the site already owns.
 * A cheap Haiku check runs first; only when it finds an overlap does Sonnet write a new title,
 * which is checked once more. Costs a fraction of a cent when the title is fine.
 */
export async function checkSeoTitle(
  client: AiModelClient,
  input: SeoTitleCheckInput,
  options: { maxRetries?: number; logger?: Logger } = {},
): Promise<SeoTitleCheckResult> {
  const { logger } = options;
  const maxRetries = options.maxRetries ?? 1;
  if (!input.takenSearches.length) return { conflicts: [], unresolved: [] };

  const overlaps = await findOverlaps(client, input, input.content.seoTitle, maxRetries, logger);
  if (!overlaps.length) {
    logger?.info('SEO title check: no overlap with other pages');
    return { conflicts: [], unresolved: [] };
  }
  const conflicts = overlaps.map((overlap) => overlap.page);
  logger?.warn(`SEO title "${input.content.seoTitle}" competes with ${conflicts.join(', ')}; writing a new one`);

  const fixed = await runAiStep<{ seoTitle: Record<Language, string> }>(
    client,
    {
      task: 'seo-title-fix',
      prompt: loadPrompt('seo-title-fix.md'),
      schema: seoTitleFixSchema,
      input: {
        page: pageSummary(input, input.content.seoTitle),
        conflicts: overlaps,
        takenSearches: input.takenSearches,
        searchTargets: searchTargetsForSlug(input.slug) || null,
      },
    },
    validateFixedTitles,
    maxRetries,
    logger,
  );

  const stillOverlapping = await findOverlaps(client, input, fixed.seoTitle.fa, maxRetries, logger);
  const unresolved = stillOverlapping.map((overlap) => overlap.page);
  if (unresolved.length) {
    logger?.warn(`New SEO title "${fixed.seoTitle.fa}" still competes with ${unresolved.join(', ')}`);
  } else {
    logger?.info(`SEO title changed to "${fixed.seoTitle.fa}"`);
  }
  return { newSeoTitle: fixed.seoTitle, conflicts, unresolved };
}

/** One line for the PR and Telegram, or '' when the title was fine. */
export function describeSeoTitleCheck(result: SeoTitleCheckResult): string {
  if (!result.conflicts.length) return '';
  const changed = `The first SEO title competed with ${result.conflicts.join(', ')}, so it was rewritten.`;
  return result.unresolved.length
    ? `${changed} The new one may still compete with ${result.unresolved.join(', ')}: please check it.`
    : changed;
}
