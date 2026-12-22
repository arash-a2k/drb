#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { repoRoot } from '../shared/paths.ts';
import { parseContentMode, type ContentMode, type Language, type PageType } from '../shared/types.ts';
import { generatePageDraft, type AiCompletionRequest, type AiModelClient, type PageDraftImageInput } from '../services/ai/orchestrator.ts';
import { AnthropicModelClient } from '../services/ai/anthropic-client.ts';
import { generatePage, validateDraft } from '../create-page.ts';
import { collectImageFiles, optimizeImage, type OptimizedImage } from '../optimize-images.ts';
import { generateSeoSlug, resolveUniqueSlug, slugify, validateSlugAvailability, validateSlugFormat } from '../shared/slug.ts';
import { loadTakenSearches } from '../shared/search-registry.ts';
import { describeSeoTitleCheck } from '../services/ai/seo-title-check.ts';

class MockCliModelClient implements AiModelClient {
  private readonly slug: string;
  private readonly title: string;

  constructor(slug: string, title: string) {
    this.slug = slug;
    this.title = title;
  }

  async completeJson(request: AiCompletionRequest): Promise<string> {
    if (request.task === 'classify-page-type') {
      return JSON.stringify({
        pageType: 'content-with-image-grid',
        navPlacement: 'treatments',
        reason: 'Dental treatment content with images.',
        confidence: 'high',
      });
    }

    if (request.task === 'seo-page-optimizer' || request.task === 'seo-light-edit') {
      const input = request.input as { sourceText: string; imageCount: number };
      return JSON.stringify({
        title: this.title,
        seoTitle: `${this.title} | دکتر ختایی`,
        seoDescription: `${this.title} در زعفرانیه با مشاوره تخصصی دکتر بابک ختایی.`,
        intro: input.sourceText,
        targetKeywords: [this.title],
        sections: [
          {
            id: 'overview',
            title: `آشنایی با ${this.title}`,
            content: input.sourceText,
            bold: [],
          },
        ],
        faq: [],
        imageAltTextBrief: Array.from({ length: input.imageCount }, () => `تصویر مربوط به ${this.title}`),
      });
    }

    if (request.task === 'fidelity-check') {
      return JSON.stringify({ unsupportedClaims: [], pricingContent: [], missingSourcePoints: [], meaningChanges: [] });
    }

    if (request.task === 'seo-overlap-check') {
      return JSON.stringify({ overlaps: [] });
    }

    const input = request.input as { persianContent: { sections: Array<{ id: string }> }; imageCount: number };
    const englishTitle = this.slug.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
    return JSON.stringify({
      en: {
        title: englishTitle,
        seoTitle: `${englishTitle} | Dr. Khatayee`,
        seoDescription: 'Specialized dental service in Zaferaniyeh with Dr. Babak Khatayee.',
        intro: 'Mock English intro.',
        sections: input.persianContent.sections.map((section) => ({ id: section.id, title: 'Overview', content: 'Mock English content.', bold: [] })),
        faq: [],
      },
      ru: {
        title: englishTitle,
        seoTitle: `${englishTitle} | Доктор Хатаи`,
        seoDescription: 'Стоматологическая услуга в Заферание у доктора Бабака Хатаи.',
        intro: 'Тестовое введение.',
        sections: input.persianContent.sections.map((section) => ({ id: section.id, title: 'Обзор', content: 'Тестовый текст.', bold: [] })),
        faq: [],
      },
      imageAlt: Array.from({ length: input.imageCount }, () => ({
        fa: `تصویر مربوط به ${this.title}`,
        en: `Image illustrating ${englishTitle}`,
        ru: `Изображение: ${englishTitle}`,
      })),
    });
  }
}

export type RunPipelineOptions = {
  title: string;
  text: string;
  slug?: string;
  images?: string[];
  sourceLanguage?: Language;
  pageGoal?: string;
  pageType?: PageType;
  contentMode?: ContentMode;
  useMockAi?: boolean;
  /** Telegram file IDs of the photos, in the same order as the downloaded files (photo_01, photo_02, ...). */
  photoFileIds?: string[];
};

export type PipelineResult = {
  slug: string;
  title: string;
  pageType: string;
  navPlacement: string;
  canonicalPath: string;
  contentMode: ContentMode;
  /** Problems the fidelity reviewer still saw; listed in the PR for the clinician. */
  reviewWarnings: string[];
  generatedFiles: string[];
  imagesCount: number;
  /** Persian SEO title, shown in the Telegram preview message. */
  seoTitle: string;
  /** Set when the first SEO title competed with another page and was rewritten. */
  seoTitleNote: string;
};

export { validateSlugFormat as validateSlug };

export async function runCreatePagePipeline(options: RunPipelineOptions): Promise<PipelineResult> {
  const title = options.title.trim();
  const text = options.text.trim();
  if (!title) throw new Error('Title is required');
  if (!text) throw new Error('Text is required');

  let baseSlug = options.slug && !/^page-\d+$/.test(options.slug) ? slugify(options.slug) : generateSeoSlug(title, text);
  const slug = resolveUniqueSlug(baseSlug, repoRoot);
  // Enforce format, reserved route rejection, and filesystem collision checks
  validateSlugAvailability(slug, repoRoot);
  const sourceLanguage: Language = options.sourceLanguage || (/[\u0600-\u06FF]/.test(text) ? 'fa' : 'en');

  // 1. Optimize images if provided
  const draftImages: PageDraftImageInput[] = [];
  if (options.images && options.images.length > 0) {
    const rawImageFiles = collectImageFiles(options.images);
    // Each photo keeps its Telegram file ID, so the bot can show the photos again to reorder them.
    const fileIds = options.photoFileIds && options.photoFileIds.length === rawImageFiles.length ? options.photoFileIds : [];
    for (let i = 0; i < rawImageFiles.length; i += 1) {
      const optimized = await optimizeImage(rawImageFiles[i], i, { slug });
      draftImages.push({
        src: optimized.publicSrc,
        sourcePath: optimized.outputPath,
        altHint: title,
        ...(fileIds[i] ? { telegramFileId: fileIds[i] } : {}),
      });
    }
  }

  // 2. Select AI Client
  const logger = {
    info: (msg: unknown, ...args: unknown[]) => console.error(msg, ...args),
    warn: (msg: unknown, ...args: unknown[]) => console.error(msg, ...args),
    error: (msg: unknown, ...args: unknown[]) => console.error(msg, ...args),
  };
  const client: AiModelClient = options.useMockAi || process.env.DRB_USE_MOCK_AI === '1'
    ? new MockCliModelClient(slug, title)
    : new AnthropicModelClient({ logger });
  const contentMode = parseContentMode(options.contentMode);

  // 3. Generate Draft via Orchestrator
  const { draft, report } = await generatePageDraft(
    {
      slug,
      pageTitle: title,
      sourceLanguage,
      sourceText: text,
      contentMode,
      pageGoal: options.pageGoal,
      preferredPageType: options.pageType,
      images: draftImages,
      takenSearches: loadTakenSearches(slug),
    },
    client,
    { logger },
  );

  // 4. Validate & Create Page
  validateDraft(draft, slug);
  const generatedFiles = generatePage(draft);

  // 5. Save draft JSON for revisions and audit trail
  const draftsDir = path.join(repoRoot, 'packages/content-automation/drafts');
  fs.mkdirSync(draftsDir, { recursive: true });
  const draftPath = path.join(draftsDir, `${draft.slug}.draft.json`);
  fs.writeFileSync(draftPath, `${JSON.stringify(draft, null, 2)}\n`);
  generatedFiles.push(draftPath);

  const canonicalPath = draft.pageType === 'treatment' || draft.navPlacement === 'treatments'
    ? `/fa/treatments/${draft.slug}`
    : `/fa/${draft.slug}`;

  const result: PipelineResult = {
    slug: draft.slug,
    title,
    pageType: draft.pageType,
    navPlacement: draft.navPlacement,
    canonicalPath,
    contentMode: report.contentMode,
    reviewWarnings: report.reviewWarnings,
    generatedFiles,
    imagesCount: draftImages.length,
    seoTitle: draft.content.fa.seoTitle,
    seoTitleNote: report.seoTitleCheck ? describeSeoTitleCheck(report.seoTitleCheck) : '',
  };

  // Always write deterministic result file for CI workflows to read
  const resultPath = path.join(draftsDir, 'last-run-result.json');
  fs.writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);

  return result;
}

function parseCliArgs(argv: string[]): RunPipelineOptions {
  let title = '';
  let text = '';
  let slug: string | undefined;
  let images: string[] = [];
  let sourceLanguage: Language | undefined;
  let pageGoal: string | undefined;
  let pageType: PageType | undefined;
  let contentMode: ContentMode | undefined;
  let photoFileIds: string[] = [];
  let useMockAi = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--title' && argv[i + 1]) {
      title = argv[i + 1];
      i += 1;
    } else if (arg === '--text' && argv[i + 1]) {
      text = argv[i + 1];
      i += 1;
    } else if (arg === '--slug' && argv[i + 1]) {
      slug = argv[i + 1];
      i += 1;
    } else if (arg === '--images' && argv[i + 1]) {
      images = argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean);
      i += 1;
    } else if (arg === '--lang' && argv[i + 1]) {
      sourceLanguage = argv[i + 1] as Language;
      i += 1;
    } else if (arg === '--goal' && argv[i + 1]) {
      pageGoal = argv[i + 1];
      i += 1;
    } else if ((arg === '--page-type' || arg === '--format') && argv[i + 1]) {
      pageType = argv[i + 1] as PageType;
      i += 1;
    } else if (arg === '--mode' && argv[i + 1]) {
      contentMode = parseContentMode(argv[i + 1]);
      i += 1;
    } else if (arg === '--photo-file-ids' && argv[i + 1]) {
      photoFileIds = argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean);
      i += 1;
    } else if (arg === '--mock') {
      useMockAi = true;
    }
  }

  return { title, text, slug, images, sourceLanguage, pageGoal, pageType, contentMode, useMockAi, photoFileIds };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  const options = parseCliArgs(process.argv.slice(2));
  runCreatePagePipeline(options)
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
