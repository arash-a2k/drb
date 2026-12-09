export type Language = 'fa' | 'en' | 'ru';
export type PageType =
  | 'single-column'
  | 'two-column'
  | 'hero-with-sections'
  | 'content-with-image-grid'
  | 'solo-image-content-lines'
  | 'gallery-only'
  | 'treatment';
export type NavPlacement = 'none' | 'main' | 'treatments';

/**
 * How much the AI may change the dentist's source text.
 * - `rewrite`: restructure and expand for SEO, but every claim must come from the source.
 * - `preserve`: keep the dentist's sentences, order and tone; light SEO edits only.
 */
export type ContentMode = 'rewrite' | 'preserve';
export const contentModes: ContentMode[] = ['rewrite', 'preserve'];
export const defaultContentMode: ContentMode = 'preserve';

export function parseContentMode(value: unknown): ContentMode {
  if (value === undefined || value === null || value === '') return defaultContentMode;
  if (typeof value === 'string' && (contentModes as string[]).includes(value)) return value as ContentMode;
  throw new Error(`Invalid content mode: ${String(value)} (expected one of ${contentModes.join(', ')})`);
}

export type ContentSectionDraft = {
  id: string;
  title: string;
  content: string;
  bold?: string[];
};

export type FaqItem = {
  question: string;
  answer: string;
};

export type DataTable = {
  title: string;
  description?: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string>>;
};

export type PageContentDraft = {
  title: string;
  seoTitle: string;
  seoDescription: string;
  intro: string;
  heroImage?: string;
  sections: ContentSectionDraft[];
  faq?: FaqItem[];
  tables?: DataTable[];
};

export type PageImageDraft = {
  telegramFileId?: string;
  sourcePath?: string;
  src: string;
  alt: Record<Language, string>;
};

export type PageDraft = {
  slug: string;
  sourceLanguage: Language;
  pageType: PageType;
  navPlacement: NavPlacement;
  canonicalPath?: string;
  contentMode?: ContentMode;
  /** The dentist's original text, kept so revisions can stay faithful to it. */
  sourceText?: string;
  targetKeywords?: string[];
  content: Record<Language, PageContentDraft>;
  images: PageImageDraft[];
};

export const supportedLanguages: Language[] = ['fa', 'en', 'ru'];
