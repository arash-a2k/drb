#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { repoRoot } from '../shared/paths.ts';
import { supportedLanguages, type Language, type PageContentDraft, type PageDraft } from '../shared/types.ts';
import { loadClinicFacts } from '../shared/clinic.ts';
import { generatePage, validateDraft } from '../create-page.ts';
import { AnthropicModelClient } from '../services/ai/anthropic-client.ts';
import { revisionSchema } from '../services/ai/ai-schemas.ts';
import { assertPublishable, collectVisibleText } from '../services/ai/content-guards.ts';
import {
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  loadPrompt,
  normalizeContent,
  runAiStep,
  type Logger,
} from '../services/ai/orchestrator.ts';
import { isSlugReserved, validateSlugFormat } from '../shared/slug.ts';
import { loadTakenSearches } from '../shared/search-registry.ts';
import { checkSeoTitle, describeSeoTitleCheck } from '../services/ai/seo-title-check.ts';

export type RevisePipelineOptions = {
  slug: string;
  revisionText: string;
  useMockAi?: boolean;
};

export { validateSlugFormat as validateSlug };

export function findExistingDraft(slug: string): { draftPath: string; draft: PageDraft } {
  validateSlugFormat(slug);
  if (isSlugReserved(slug)) {
    throw new Error(`Security validation error: Slug "${slug}" is a reserved system route and cannot be revised via automated content pipeline.`);
  }

  const draftsDir = path.join(repoRoot, 'packages/content-automation/drafts');
  const draftPath = path.join(draftsDir, `${slug}.draft.json`);

  if (!fs.existsSync(draftPath)) {
    throw new Error(`Could not find existing PageDraft at ${draftPath}. Revisions require an existing draft.`);
  }

  const draft = JSON.parse(fs.readFileSync(draftPath, 'utf8')) as PageDraft;
  return { draftPath, draft };
}

type RevisionOutput = {
  changeSummary: string;
  content: Record<Language, PageContentDraft>;
  imageAlt: Array<Record<Language, string>>;
};

const stderrLogger: Logger = {
  info: (msg, ...args) => console.error(msg, ...args),
  warn: (msg, ...args) => console.error(msg, ...args),
  error: (msg, ...args) => console.error(msg, ...args),
};

/** Only the text a reader sees is sent to the model; images, tables and the hero image stay code-controlled. */
function editableContent(content: PageContentDraft) {
  return {
    title: content.title,
    seoTitle: content.seoTitle,
    seoDescription: content.seoDescription,
    intro: content.intro,
    sections: content.sections,
    faq: content.faq || [],
  };
}

/**
 * Validates the model's revision and keeps the three languages structurally in step.
 * Throws with a specific reason so the retry can fix it.
 */
export function validateRevision(original: PageDraft, output: RevisionOutput): RevisionOutput {
  const content = {} as Record<Language, PageContentDraft>;
  for (const lang of supportedLanguages) {
    const revised = output.content?.[lang];
    if (!revised) throw new Error(`Revision is missing the ${lang} content`);
    const normalized = normalizeContent(revised);
    if (!normalized.title || !normalized.seoTitle || !normalized.seoDescription || !normalized.sections.length) {
      throw new Error(`Revised ${lang} content needs a title, seoTitle, seoDescription and at least one section`);
    }
    assertPublishable(collectVisibleText(normalized), `Revised ${lang} content`);
    content[lang] = normalized;
  }

  const fa = content.fa;
  if (fa.seoTitle.length >= SEO_TITLE_MAX || fa.seoDescription.length >= SEO_DESCRIPTION_MAX) {
    throw new Error(`Revised fa seoTitle must be under ${SEO_TITLE_MAX} characters and seoDescription under ${SEO_DESCRIPTION_MAX}`);
  }
  for (const lang of ['en', 'ru'] as const) {
    if (content[lang].sections.length !== fa.sections.length || (content[lang].faq || []).length !== (fa.faq || []).length) {
      throw new Error(`Revised ${lang} content must have the same number of sections and FAQ items as the Persian content`);
    }
    content[lang] = {
      ...content[lang],
      sections: content[lang].sections.map((section, index) => ({ ...section, id: fa.sections[index].id })),
    };
  }

  const imageAlt = Array.isArray(output.imageAlt) && output.imageAlt.length === (original.images || []).length
    ? output.imageAlt
    : (original.images || []).map((image) => image.alt);
  assertPublishable(imageAlt.flatMap((alt) => Object.values(alt || {})), 'Revised image alt text');

  return { changeSummary: (output.changeSummary || '').trim(), content, imageAlt };
}

/**
 * C3 Defense: structural properties (slug, page type, navigation, image sources, tables, hero image)
 * stay exactly as they were; only reader-facing text and image alt text can change.
 */
function applySafeContentPatch(original: PageDraft, revision: RevisionOutput): PageDraft {
  const patchLanguage = (lang: Language): PageContentDraft => {
    const before = original.content[lang];
    const after = revision.content[lang];
    return {
      ...after,
      ...(before.heroImage ? { heroImage: before.heroImage } : {}),
      tables: before.tables || [],
    };
  };

  return {
    ...original,
    content: {
      fa: patchLanguage('fa'),
      en: patchLanguage('en'),
      ru: patchLanguage('ru'),
    },
    images: (original.images || []).map((image, index) => ({
      ...image,
      alt: revision.imageAlt[index] && revision.imageAlt[index].fa && revision.imageAlt[index].en && revision.imageAlt[index].ru
        ? revision.imageAlt[index]
        : image.alt,
    })),
  };
}

export type ReviseResult = {
  slug: string;
  canonicalPath: string;
  updatedFiles: string[];
  changeSummary: string;
  /** Persian SEO title after the change, shown in the Telegram message. */
  seoTitle: string;
  /** Set when the revised SEO title competed with another page and was rewritten. */
  seoTitleNote: string;
};

export function canonicalPathFor(draft: PageDraft): string {
  return draft.pageType === 'treatment' || draft.navPlacement === 'treatments'
    ? `/fa/treatments/${draft.slug}`
    : `/fa/${draft.slug}`;
}

/** Writes the result file the revise workflow reads (canonical path, summary for Telegram). */
export function writeReviseResult(result: ReviseResult): void {
  const draftsDir = path.join(repoRoot, 'packages/content-automation/drafts');
  fs.mkdirSync(draftsDir, { recursive: true });
  fs.writeFileSync(path.join(draftsDir, 'last-revise-result.json'), `${JSON.stringify(result, null, 2)}\n`);
}

export async function runRevisePagePipeline(options: RevisePipelineOptions): Promise<ReviseResult> {
  const { slug, revisionText, useMockAi } = options;
  if (!slug) throw new Error('Slug is required');
  if (!revisionText) throw new Error('Revision text is required');

  const { draftPath, draft } = findExistingDraft(slug);

  let updatedDraft: PageDraft = draft;
  let changeSummary = '';
  let seoTitleNote = '';

  if (useMockAi || process.env.DRB_USE_MOCK_AI === '1') {
    // Mock revision: safely update the Persian intro
    const mockRevision = validateRevision(draft, {
      changeSummary: 'Mock revision of the Persian intro.',
      content: {
        ...draft.content,
        fa: { ...draft.content.fa, intro: `${draft.content.fa.intro} (ویرایش شده: ${revisionText})` },
      },
      imageAlt: (draft.images || []).map((image) => image.alt),
    });
    updatedDraft = applySafeContentPatch(draft, mockRevision);
    changeSummary = mockRevision.changeSummary;
  } else {
    const client = new AnthropicModelClient({ logger: stderrLogger });
    const facts = loadClinicFacts();
    const revision = await runAiStep<RevisionOutput>(
      client,
      {
        task: 'revise-page',
        prompt: loadPrompt('revise-page.md'),
        schema: revisionSchema,
        input: {
          revisionRequest: revisionText,
          contentMode: draft.contentMode || 'rewrite',
          sourceText: draft.sourceText || '',
          clinicFacts: { doctor: facts.doctor, location: facts.location, phoneNumbers: facts.phoneNumbers },
          currentContent: {
            fa: editableContent(draft.content.fa),
            en: editableContent(draft.content.en),
            ru: editableContent(draft.content.ru),
          },
          currentImageAlt: (draft.images || []).map((image) => image.alt),
        },
      },
      (output) => validateRevision(draft, output),
      2,
      stderrLogger,
    );
    updatedDraft = applySafeContentPatch(draft, revision);
    changeSummary = revision.changeSummary;

    // A revision must not move the SEO title onto a search another page owns.
    const seoCheck = await checkSeoTitle(
      client,
      { slug, url: canonicalPathFor(updatedDraft), content: updatedDraft.content.fa, takenSearches: loadTakenSearches(slug) },
      { logger: stderrLogger },
    );
    if (seoCheck.newSeoTitle) {
      const titles = seoCheck.newSeoTitle;
      updatedDraft = {
        ...updatedDraft,
        content: {
          fa: { ...updatedDraft.content.fa, seoTitle: titles.fa },
          en: { ...updatedDraft.content.en, seoTitle: titles.en },
          ru: { ...updatedDraft.content.ru, seoTitle: titles.ru },
        },
      };
    }
    seoTitleNote = describeSeoTitleCheck(seoCheck);
  }

  // Validate updated draft
  validateDraft(updatedDraft, slug);

  // Write updated draft to disk
  fs.writeFileSync(draftPath, `${JSON.stringify(updatedDraft, null, 2)}\n`);

  // Re-generate page files
  const updatedFiles = generatePage(updatedDraft);
  updatedFiles.push(draftPath);

  const result: ReviseResult = {
    slug,
    canonicalPath: canonicalPathFor(updatedDraft),
    updatedFiles,
    changeSummary,
    seoTitle: updatedDraft.content.fa.seoTitle,
    seoTitleNote,
  };
  writeReviseResult(result);
  return result;
}

function parseCliArgs(argv: string[]): RevisePipelineOptions {
  let slug = '';
  let revisionText = '';
  let useMockAi = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--slug' && argv[i + 1]) {
      slug = argv[i + 1];
      i += 1;
    } else if (arg === '--revision' && argv[i + 1]) {
      revisionText = argv[i + 1];
      i += 1;
    } else if (arg === '--mock') {
      useMockAi = true;
    }
  }

  return { slug, revisionText, useMockAi };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  const options = parseCliArgs(process.argv.slice(2));
  runRevisePagePipeline(options)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
