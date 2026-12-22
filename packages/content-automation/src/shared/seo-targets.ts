/**
 * What patients type into Google for each treatment, from Search Console
 * (dr-khatayee.com, Sep-Dec 2026). The writer uses these phrases in titles and
 * headings; they never add facts to a page.
 *
 * Phrases are listed without "بهترین" (best): it is how people search, but
 * Google matches the rest of the phrase and the clinic does not make
 * superlative claims. Update from Search Console every few months.
 */
export type SearchTargets = {
  /** Main phrase: belongs in seoTitle and, where natural, the page title. */
  primary: string;
  /** Variants for headings and text, only where the dentist's text supports them. */
  related: string[];
};

export const SEO_TARGETS: Record<string, SearchTargets> = {
  'composite-veneer': { primary: 'کامپوزیت دندان زعفرانیه', related: ['کامپوزیت در زعفرانیه', 'ونیر کامپوزیت', 'دکتر کامپوزیت در زعفرانیه'] },
  'dental-laminates': { primary: 'لمینت دندان زعفرانیه', related: ['لمینت در زعفرانیه', 'لمینت سرامیکی', 'متخصص لمینت در زعفرانیه'] },
  'dental-implants': { primary: 'ایمپلنت دندان زعفرانیه', related: ['ایمپلنت دندان در زعفرانیه', 'ایمپلنت دندان تهران'] },
  // Treatments without a page yet, ordered by search impressions.
  'dental-prosthetics': { primary: 'پروتز دندان زعفرانیه', related: ['پروتز فک', 'دکتر پروتز فک در زعفرانیه', 'دندان مصنوعی'] },
  'teeth-whitening': { primary: 'بلیچینگ دندان زعفرانیه', related: ['بلیچینگ در زعفرانیه', 'سفید کردن دندان'] },
  'root-canal-treatment': { primary: 'عصب کشی دندان زعفرانیه', related: ['درمان ریشه دندان', 'عصب کشی در زعفرانیه'] },
  'gum-treatment': { primary: 'درمان لثه زعفرانیه', related: ['دکتر لثه در زعفرانیه', 'جراحی لثه'] },
  'smile-makeover': { primary: 'طراحی لبخند زعفرانیه', related: ['طراحی لبخند', 'اسمایل دیزاین', 'لبخند هالیوودی'] },
  // Overview of all services; links to the treatment pages rather than competing with them.
  'dental-services': { primary: 'خدمات دندانپزشکی زعفرانیه', related: ['دندانپزشکی زعفرانیه', 'دندانپزشکی مقدس اردبیلی'] },
};

/**
 * Targets for a slug. A numbered page ("dental-laminates-2") gets none: the original page already owns
 * those searches, so the numbered one must find its own angle (see search-registry.ts).
 */
export function searchTargetsForSlug(slug: string): SearchTargets | undefined {
  return SEO_TARGETS[slug];
}
