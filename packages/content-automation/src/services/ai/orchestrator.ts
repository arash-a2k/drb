import fs from 'fs';
import path from 'path';
import Ajv from 'ajv';
import { promptRoot, schemaPath } from '../../shared/paths.ts';
import { loadClinicFacts, loadSeoGuideWithoutPricing, type ClinicFacts } from '../../shared/clinic.ts';
import {
  supportedLanguages,
  defaultContentMode,
  type ContentMode,
  type ContentSectionDraft,
  type FaqItem,
  type Language,
  type NavPlacement,
  type PageContentDraft,
  type PageDraft,
  type PageType,
} from '../../shared/types.ts';
import { classifierSchema, fidelityCheckSchema, persianPageSchema, translationSchema } from './ai-schemas.ts';
import { searchTargetsForSlug } from '../../shared/seo-targets.ts';
import { assertPublishable, assertPreservesSource, collectVisibleText, type OverlapReport } from './content-guards.ts';
import type { TakenSearch } from '../../shared/search-registry.ts';
import { checkSeoTitle, type SeoTitleCheckResult } from './seo-title-check.ts';

export type PageDraftImageInput = {
  src: string;
  telegramFileId?: string;
  sourcePath?: string;
  altHint?: string;
};

export type GeneratePageDraftInput = {
  slug: string;
  pageTitle: string;
  sourceLanguage: Language;
  sourceText: string;
  contentMode?: ContentMode;
  pageGoal?: string;
  preferredPageType?: PageType;
  navPlacement?: NavPlacement;
  images?: PageDraftImageInput[];
  /**
   * Searches the site's other pages already aim at (search-registry.ts). When given, the writer is told
   * to avoid them and the SEO title is checked against them; when absent, both are skipped.
   */
  takenSearches?: TakenSearch[];
};

export type AiTask =
  | 'classify-page-type'
  | 'seo-page-optimizer'
  | 'seo-light-edit'
  | 'fidelity-check'
  | 'translate-page'
  | 'revise-page'
  | 'seo-overlap-check'
  | 'seo-title-fix';

export type AiCompletionRequest = {
  task: AiTask;
  /** System prompt for the step. */
  prompt: string;
  input: unknown;
  attempt: number;
  /** JSON schema the reply must follow (structured outputs). */
  schema?: Record<string, unknown>;
  /** Why the previous attempt was rejected; sent back so the retry can fix it. */
  feedback?: string;
};

export type AiModelClient = {
  completeJson(request: AiCompletionRequest): Promise<string>;
};

export type Logger = Pick<Console, 'info' | 'warn' | 'error'>;

export type OrchestratorOptions = {
  /** Retries per AI step when its output fails validation. */
  maxRetries?: number;
  /** How many times the page may be rewritten after the fidelity reviewer finds problems. */
  maxFidelityRevisions?: number;
  logger?: Logger;
};

export type GenerationReport = {
  contentMode: ContentMode;
  /** Problems the fidelity reviewer still saw after the last rewrite; shown to the clinician for review. */
  reviewWarnings: string[];
  fidelityRounds: number;
  overlap?: OverlapReport;
  /** Whether the SEO title competed with another page and was rewritten; absent when not checked. */
  seoTitleCheck?: SeoTitleCheckResult;
};

export type GeneratePageDraftResult = {
  draft: PageDraft;
  report: GenerationReport;
};

type ClassifierOutput = {
  pageType: PageType;
  navPlacement: NavPlacement;
  reason: string;
  confidence?: 'low' | 'medium' | 'high';
};

type PersianPageOutput = {
  title: string;
  seoTitle: string;
  seoDescription: string;
  intro: string;
  targetKeywords: string[];
  sections: ContentSectionDraft[];
  faq: FaqItem[];
  imageAltTextBrief: string[];
};

type QuotedIssue = { quote: string; reason: string; needsFix: boolean };
type MissingPoint = { point: string; aboutPricing: boolean };

type FidelityOutput = {
  unsupportedClaims: QuotedIssue[];
  pricingContent: QuotedIssue[];
  missingSourcePoints: MissingPoint[];
  meaningChanges: QuotedIssue[];
};

type TranslationOutput = {
  en: PageContentDraft;
  ru: PageContentDraft;
  imageAlt: Array<Record<Language, string>>;
};

const allowedPageTypes = new Set<PageType>([
  'single-column',
  'two-column',
  'hero-with-sections',
  'content-with-image-grid',
  'solo-image-content-lines',
  'gallery-only',
  'treatment',
]);
const allowedNavPlacements = new Set<NavPlacement>(['none', 'main', 'treatments']);
const treatmentNavPageTypes = new Set<PageType>(['treatment', 'content-with-image-grid', 'solo-image-content-lines']);

export const SEO_TITLE_MAX = 60;
export const SEO_DESCRIPTION_MAX = 155;

function readText(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8');
}

export function loadPrompt(name: string): string {
  return readText(path.join(promptRoot, name));
}

export function stripMarkdownJsonWrapper(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1).trim();
  }
  return trimmed;
}

export function parseAiJson<T>(raw: string): T {
  return JSON.parse(stripMarkdownJsonWrapper(raw)) as T;
}

function assertPageType(value: unknown): asserts value is PageType {
  if (typeof value !== 'string' || !allowedPageTypes.has(value as PageType)) {
    throw new Error(`Invalid pageType: ${String(value)}`);
  }
}

function assertNavPlacement(value: unknown): asserts value is NavPlacement {
  if (typeof value !== 'string' || !allowedNavPlacements.has(value as NavPlacement)) {
    throw new Error(`Invalid navPlacement: ${String(value)}`);
  }
}

function assertLogicalPagePlacement(pageType: PageType, navPlacement: NavPlacement): void {
  if (pageType === 'treatment' && navPlacement !== 'treatments') {
    throw new Error('pageType "treatment" requires navPlacement "treatments"');
  }
  if (navPlacement === 'treatments' && !treatmentNavPageTypes.has(pageType)) {
    throw new Error('navPlacement "treatments" requires a treatment-compatible pageType');
  }
}

function validateClassifierOutput(output: ClassifierOutput): ClassifierOutput {
  assertPageType(output.pageType);
  assertNavPlacement(output.navPlacement);
  assertLogicalPagePlacement(output.pageType, output.navPlacement);
  if (!output.reason) {
    throw new Error('Classifier output requires a reason');
  }
  return output;
}

function normalizeText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function toSlugId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function uniqueStrings(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map((value) => normalizeText(value)).filter(Boolean))];
}

/** Gives every section a valid, unique id and keeps only bold phrases that actually appear in its text. */
export function normalizeSections(sections: ContentSectionDraft[] | undefined): ContentSectionDraft[] {
  const usedIds = new Set<string>();
  return (sections || []).map((section, index) => {
    let id = toSlugId(normalizeText(section.id)) || `section-${index + 1}`;
    while (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);
    const content = normalizeText(section.content);
    return {
      id,
      title: normalizeText(section.title),
      content,
      bold: uniqueStrings(section.bold).filter((phrase) => content.includes(phrase)),
    };
  });
}

function normalizeFaq(items: FaqItem[] | undefined): FaqItem[] {
  return (items || []).map((item) => ({
    question: normalizeText(item.question),
    answer: normalizeText(item.answer),
  })).filter((item) => item.question && item.answer);
}

export function normalizeContent(content: PageContentDraft): PageContentDraft {
  return {
    title: normalizeText(content.title),
    seoTitle: normalizeText(content.seoTitle),
    seoDescription: normalizeText(content.seoDescription),
    intro: normalizeText(content.intro),
    ...(content.heroImage ? { heroImage: content.heroImage } : {}),
    sections: normalizeSections(content.sections),
    faq: normalizeFaq(content.faq),
    tables: content.tables || [],
  };
}

function buildPersianContent(page: PersianPageOutput): PageContentDraft {
  return normalizeContent({
    title: page.title,
    seoTitle: page.seoTitle,
    seoDescription: page.seoDescription,
    intro: page.intro,
    sections: page.sections,
    faq: page.faq,
    tables: [],
  });
}

function assertPageContentComplete(content: PageContentDraft, label: string): void {
  if (!content.title || !content.seoTitle || !content.seoDescription) {
    throw new Error(`${label} requires title, seoTitle, and seoDescription`);
  }
  if (!content.sections.length) {
    throw new Error(`${label} requires at least one section`);
  }
  for (const section of content.sections) {
    if (!section.title || !section.content) {
      throw new Error(`${label} section "${section.id}" needs both a title and content`);
    }
  }
}

function assertSeoLengths(content: PageContentDraft, label: string): void {
  if (content.seoTitle.length >= SEO_TITLE_MAX) {
    throw new Error(`${label} seoTitle is ${content.seoTitle.length} characters; it must be under ${SEO_TITLE_MAX}`);
  }
  if (content.seoDescription.length >= SEO_DESCRIPTION_MAX) {
    throw new Error(`${label} seoDescription is ${content.seoDescription.length} characters; it must be under ${SEO_DESCRIPTION_MAX}`);
  }
}

function warnSeoLengths(content: PageContentDraft, label: string, logger?: Logger): void {
  try {
    assertSeoLengths(content, label);
  } catch (error) {
    logger?.warn(error instanceof Error ? error.message : String(error));
  }
}

function validatePersianPage(
  output: PersianPageOutput,
  context: { contentMode: ContentMode; sourceText: string; sourceLanguage: Language },
): PersianPageOutput {
  const content = buildPersianContent(output);
  assertPageContentComplete(content, 'Persian page');
  assertSeoLengths(content, 'Persian page');
  assertPublishable(collectVisibleText(content), 'Persian page');
  // The overlap check compares words, so it only applies when the dentist also wrote in Persian.
  if (context.contentMode === 'preserve' && context.sourceLanguage === 'fa') {
    assertPreservesSource(context.sourceText, content);
  }
  return output;
}

/**
 * Only findings the reviewer says need a fix count. Pricing the writer left out
 * on purpose is never an issue: the reviewer tags it, and it is dropped here.
 */
function listFidelityIssues(review: FidelityOutput): string[] {
  const needsFix = (issue: QuotedIssue) => issue.needsFix !== false;
  return [
    ...(review.unsupportedClaims || []).filter(needsFix).map((issue) => `Not supported by the dentist's text: "${issue.quote}" (${issue.reason})`),
    ...(review.pricingContent || []).filter(needsFix).map((issue) => `Pricing guidance is not allowed: "${issue.quote}" (${issue.reason})`),
    ...(review.missingSourcePoints || [])
      .filter((item) => typeof item === 'string' || !item.aboutPricing)
      .map((item) => `Missing from the page but in the dentist's text: ${typeof item === 'string' ? item : item.point}`),
    ...(review.meaningChanges || []).filter(needsFix).map((issue) => `Changes the dentist's meaning: "${issue.quote}" (${issue.reason})`),
  ];
}

function validateFidelityOutput(output: FidelityOutput): FidelityOutput {
  for (const key of ['unsupportedClaims', 'pricingContent', 'missingSourcePoints', 'meaningChanges'] as const) {
    if (!Array.isArray(output[key])) {
      throw new Error(`Fidelity check output requires ${key}[]`);
    }
  }
  return output;
}

/** English and Russian must mirror the Persian page's structure exactly. */
function alignTranslation(fa: PageContentDraft, translated: PageContentDraft, lang: Language): PageContentDraft {
  const content = normalizeContent(translated);
  assertPageContentComplete(content, `${lang} translation`);
  if (content.sections.length !== fa.sections.length) {
    throw new Error(`${lang} translation has ${content.sections.length} sections; the Persian page has ${fa.sections.length}`);
  }
  if ((content.faq || []).length !== (fa.faq || []).length) {
    throw new Error(`${lang} translation has ${(content.faq || []).length} FAQ items; the Persian page has ${(fa.faq || []).length}`);
  }
  assertPublishable(collectVisibleText(content), `${lang} translation`);
  return {
    ...content,
    sections: content.sections.map((section, index) => ({ ...section, id: fa.sections[index].id })),
  };
}

function buildCanonicalPath(input: GeneratePageDraftInput, classification: ClassifierOutput): string {
  return classification.navPlacement === 'treatments' || classification.pageType === 'treatment'
    ? `/treatments/${input.slug}`
    : `/${input.slug}`;
}

function buildImages(input: GeneratePageDraftInput, imageAlt: Array<Record<Language, string>>): PageDraft['images'] {
  return (input.images || []).map((image, index) => {
    const fallback = image.altHint || input.pageTitle;
    const alt = imageAlt[index];
    return {
      telegramFileId: image.telegramFileId,
      sourcePath: image.sourcePath,
      src: image.src,
      alt: {
        fa: normalizeText(alt?.fa) || fallback,
        en: normalizeText(alt?.en) || fallback,
        ru: normalizeText(alt?.ru) || fallback,
      },
    };
  });
}

export function validatePageDraft(draft: PageDraft): void {
  const schema = JSON.parse(readText(schemaPath));
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  if (validate(draft)) {
    return;
  }

  const errors = (validate.errors || [])
    .map((error: { instancePath?: string; message?: string }) => `${error.instancePath || '/'} ${error.message}`)
    .join('\n');
  throw new Error(`Generated PageDraft is invalid:\n${errors}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Runs one AI step, validating its output in code. When validation fails, the reason is sent back to the
 * model on the next attempt so it can fix the specific problem instead of guessing again.
 */
export async function runAiStep<T>(
  client: AiModelClient,
  request: Omit<AiCompletionRequest, 'attempt' | 'feedback'>,
  validate: (output: T) => T,
  maxRetries: number,
  logger?: Logger,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    try {
      logger?.info(`Running AI step ${request.task}, attempt ${attempt}`);
      const raw = await client.completeJson({
        ...request,
        attempt,
        feedback: lastError ? errorMessage(lastError) : undefined,
      });
      return validate(parseAiJson<T>(raw));
    } catch (error) {
      lastError = error;
      logger?.warn(`AI step ${request.task} failed on attempt ${attempt}: ${errorMessage(error)}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function clinicFactsForPrompt(facts: ClinicFacts) {
  return {
    doctor: facts.doctor,
    clinicName: facts.clinicName.fa,
    location: facts.location,
    phoneNumbers: facts.phoneNumbers,
  };
}

export async function generatePageDraft(
  input: GeneratePageDraftInput,
  client: AiModelClient,
  options: OrchestratorOptions = {},
): Promise<GeneratePageDraftResult> {
  const logger = options.logger;
  const maxRetries = options.maxRetries ?? 2;
  const maxFidelityRevisions = options.maxFidelityRevisions ?? 1;
  const contentMode = input.contentMode || defaultContentMode;
  const imageCount = input.images?.length || 0;
  if (imageCount > 10) {
    throw new Error(`A page can include at most 10 images; received ${imageCount}`);
  }
  const clinicFacts = clinicFactsForPrompt(loadClinicFacts());

  // 1. Choose the page layout.
  const classifier = await runAiStep<ClassifierOutput>(
    client,
    {
      task: 'classify-page-type',
      prompt: loadPrompt('classify-page-type.md'),
      schema: classifierSchema,
      input: {
        pageTitle: input.pageTitle,
        sourceLanguage: input.sourceLanguage,
        sourceText: input.sourceText,
        pageGoal: input.pageGoal || '',
        preferredPageType: input.preferredPageType || '',
        navPlacement: input.navPlacement || 'none',
        imageCount,
        hasHeroImage: imageCount > 0,
        isDentalService: /لمینت|کامپوزیت|ایمپلنت|ونیر|بلیچینگ|ارتودنسی|dental|implant|veneer|laminate|composite/i.test(input.sourceText),
      },
    },
    validateClassifierOutput,
    maxRetries,
    logger,
  );
  // The classifier already honours the user's preferred layout when it fits the content.
  const { pageType, navPlacement } = classifier;

  // 2. Write the Persian page, then have a second model check it against the dentist's text.
  const writeTask: AiTask = contentMode === 'rewrite' ? 'seo-page-optimizer' : 'seo-light-edit';
  const writePrompt = loadPrompt(contentMode === 'rewrite' ? 'seo-page-optimizer.md' : 'seo-light-edit.md');
  const seoGuide = loadSeoGuideWithoutPricing();
  const validationContext = { contentMode, sourceText: input.sourceText, sourceLanguage: input.sourceLanguage };

  let page: PersianPageOutput | undefined;
  let persianContent: PageContentDraft | undefined;
  let remainingIssues: string[] = [];
  let fidelityRounds = 0;

  for (let round = 0; round <= maxFidelityRevisions; round += 1) {
    const previous = round > 0 && persianContent
      ? { previousAttempt: persianContent, reviewerFeedback: remainingIssues }
      : {};
    page = await runAiStep<PersianPageOutput>(
      client,
      {
        task: writeTask,
        prompt: writePrompt,
        schema: persianPageSchema,
        input: {
          pageTitle: input.pageTitle,
          sourceLanguage: input.sourceLanguage,
          sourceText: input.sourceText,
          pageGoal: input.pageGoal || '',
          pageType,
          navPlacement,
          imageCount,
          clinicFacts,
          seoGuide,
          searchTargets: searchTargetsForSlug(input.slug) || null,
          ...(input.takenSearches?.length ? { takenSearches: input.takenSearches } : {}),
          ...previous,
        },
      },
      (output) => validatePersianPage(output, validationContext),
      maxRetries,
      logger,
    );
    persianContent = buildPersianContent(page);

    fidelityRounds += 1;
    const review = await runAiStep<FidelityOutput>(
      client,
      {
        task: 'fidelity-check',
        prompt: loadPrompt('fidelity-check.md'),
        schema: fidelityCheckSchema,
        input: {
          contentMode,
          sourceLanguage: input.sourceLanguage,
          sourceText: input.sourceText,
          clinicFacts,
          generatedPage: persianContent,
        },
      },
      validateFidelityOutput,
      maxRetries,
      logger,
    );
    remainingIssues = listFidelityIssues(review);
    if (!remainingIssues.length) {
      logger?.info(`Fidelity check passed on round ${fidelityRounds}`);
      break;
    }
    logger?.warn(`Fidelity check found ${remainingIssues.length} issue(s) on round ${fidelityRounds}:\n- ${remainingIssues.join('\n- ')}`);
  }

  if (!page || !persianContent) {
    throw new Error('Persian page generation produced no content');
  }
  // The SEO title must not aim at a search another page already owns. Only seoTitle changes, so the
  // dentist's text and the Light Touch check are untouched; translation then follows the new title.
  let seoTitleCheck: SeoTitleCheckResult | undefined;
  if (input.takenSearches?.length) {
    const url = buildCanonicalPath(input, classifier);
    seoTitleCheck = await checkSeoTitle(
      client,
      { slug: input.slug, url: `/fa${url}`, content: persianContent, takenSearches: input.takenSearches },
      { maxRetries, logger },
    );
    if (seoTitleCheck.newSeoTitle) {
      persianContent = { ...persianContent, seoTitle: seoTitleCheck.newSeoTitle.fa };
    }
  }

  const faContent = persianContent;
  const overlap = contentMode === 'preserve' && input.sourceLanguage === 'fa'
    ? assertPreservesSource(input.sourceText, faContent)
    : undefined;

  // 3. Translate. The Persian page is copied by code, so translation cannot alter it.
  const imageAltTextBrief = (page.imageAltTextBrief || []).slice(0, imageCount);
  const translation = await runAiStep<TranslationOutput>(
    client,
    {
      task: 'translate-page',
      prompt: loadPrompt('translate-page.md'),
      schema: translationSchema,
      input: {
        persianContent: faContent,
        imageCount,
        imageAltTextBrief,
        targetKeywords: uniqueStrings(page.targetKeywords),
        phoneNumbers: clinicFacts.phoneNumbers,
      },
    },
    (output) => {
      if (!Array.isArray(output.imageAlt)) {
        throw new Error('Translation output requires imageAlt[]');
      }
      if (output.imageAlt.length < imageCount) {
        throw new Error(`Translation output has ${output.imageAlt.length} image alt entries; expected ${imageCount}`);
      }
      return {
        en: alignTranslation(faContent, output.en, 'en'),
        ru: alignTranslation(faContent, output.ru, 'ru'),
        imageAlt: output.imageAlt,
      };
    },
    maxRetries,
    logger,
  );
  warnSeoLengths(translation.en, 'en', logger);
  warnSeoLengths(translation.ru, 'ru', logger);
  const imageAltTexts = buildImages(input, translation.imageAlt);
  assertPublishable(imageAltTexts.flatMap((image) => Object.values(image.alt)), 'Image alt text');

  const draft: PageDraft = {
    slug: input.slug,
    sourceLanguage: input.sourceLanguage,
    pageType,
    navPlacement,
    canonicalPath: buildCanonicalPath(input, classifier),
    contentMode,
    sourceText: input.sourceText,
    targetKeywords: uniqueStrings(page.targetKeywords),
    content: {
      fa: faContent,
      en: translation.en,
      ru: translation.ru,
    },
    images: imageAltTexts,
  };
  validatePageDraft(draft);
  logger?.info(`Generated valid PageDraft for ${input.slug} (${contentMode} mode)`);

  return {
    draft,
    report: {
      contentMode,
      reviewWarnings: remainingIssues,
      fidelityRounds,
      overlap,
      ...(seoTitleCheck ? { seoTitleCheck } : {}),
    },
  };
}
