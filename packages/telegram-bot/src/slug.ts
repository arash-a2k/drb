export const DENTAL_SLUG_MAP: Array<{ keywords: string[]; slug: string }> = [
  { keywords: ['کامپوزیت ونیر', 'ونیر کامپوزیت', 'کامپوزیت دندان', 'کامپوزیت', 'композитные виниры', 'композит'], slug: 'composite-veneer' },
  { keywords: ['لمینت سرامیکی', 'لمینت دندان', 'ونیر سرامیکی', 'لمینت', 'керамические виниры', 'виниры', 'laminate'], slug: 'dental-laminates' },
  { keywords: ['ایمپلنت دیجیتال', 'دیجیتال ایمپلنت', 'digital implant'], slug: 'digital-dental-implants' },
  { keywords: ['ایمپلنت فوری', 'immediate implant'], slug: 'immediate-dental-implants' },
  { keywords: ['ایمپلنت دندان', 'کاشت دندان', 'ایمپلنت', 'имплантация', 'имплант', 'dental implant'], slug: 'dental-implants' },
  { keywords: ['بلیچینگ دندان', 'سفید کردن دندان', 'بلیچینگ', 'отбеливание зубов', 'отбеливание', 'teeth whitening', 'bleaching'], slug: 'teeth-whitening' },
  { keywords: ['جرم گیری دندان', 'بروساژ دندان', 'جرم گیری', 'جرمگیری', 'بروساژ', 'чистка зубов', 'teeth cleaning'], slug: 'teeth-cleaning' },
  { keywords: ['عصب کشی', 'درمان ریشه', 'عصبکشی', 'эндодонтия', 'root canal'], slug: 'root-canal-treatment' },
  { keywords: ['ارتودنسی نامرئی', 'اینویزیلاین', 'اینویزالاین'], slug: 'invisible-orthodontics' },
  { keywords: ['ارتودنسی', 'ارتودونسی', 'ортодонтия', 'orthodontics'], slug: 'orthodontics' },
  { keywords: ['روکش زیرکونیا', 'روکش سرامیکی', 'روکش دندان', 'روکش', 'коронки', 'dental crown'], slug: 'dental-crowns' },
  { keywords: ['طراحی لبخند', 'اصلاح طرح لبخند', 'لبخند هالیوودی', 'дизайн улыбки', 'smile design', 'smile makeover'], slug: 'smile-makeover' },
  { keywords: ['جراحی لثه', 'لیفت لثه', 'درمان لثه', 'پریودنتال', 'لثه', 'лечение десен', 'gum surgery', 'periodontal'], slug: 'gum-treatment' },
  { keywords: ['دندانپزشکی اطفال', 'دندانپزشکی کودکان', 'детская стоматология', 'pediatric'], slug: 'pediatric-dentistry' },
  { keywords: ['پروتز دندان', 'پروتز فک', 'دندان مصنوعی', 'پروتز', 'протезирование', 'dentures'], slug: 'dental-prosthetics' },
  { keywords: ['دندانپزشکی دیجیتال', 'digital dentistry'], slug: 'digital-dentistry' },
  { keywords: ['دندان عقل', 'جراحی دندان عقل', 'wisdom tooth'], slug: 'wisdom-tooth-extraction' },
  { keywords: ['دندانپزشکی زیبایی', 'زیبایی دندان', 'эстетическая стоматология', 'cosmetic dentistry'], slug: 'cosmetic-dentistry' },
];

export function generateSeoSlug(title: string, text = ''): string {
  const normalizedTitle = (title || '').toLowerCase();
  const normalizedText = (text || '').toLowerCase();

  for (const entry of DENTAL_SLUG_MAP) {
    if (entry.keywords.some((kw) => normalizedTitle.includes(kw.toLowerCase()))) {
      return entry.slug;
    }
  }

  const asciiMatch = normalizedTitle.match(/[a-z0-9]+/g);
  if (asciiMatch && asciiMatch.length > 0) {
    const candidate = asciiMatch.join('-');
    if (candidate.length >= 3 && !/^page-\d+$/.test(candidate)) {
      return candidate;
    }
  }

  for (const entry of DENTAL_SLUG_MAP) {
    if (entry.keywords.some((kw) => normalizedText.includes(kw.toLowerCase()))) {
      return entry.slug;
    }
  }

  return `treatment-${Date.now().toString(36)}`;
}

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Repo paths that mean a slug is taken; same list as content-automation's checkSlugCollision. */
export function slugCandidatePaths(slug: string): string[] {
  return [
    `pages/${slug}`,
    `app/${slug}.js`,
    `app/${slug}.jsx`,
    `app/${slug}`,
    `app/[lang]/${slug}.jsx`,
    `app/[lang]/${slug}.js`,
    `app/[lang]/${slug}`,
    `app/[lang]/treatments/${slug}`,
    `app/treatments/${slug}`,
    `packages/content-automation/drafts/${slug}.draft.json`,
  ];
}

/** First free slug: the slug itself, else slug-2, slug-3, ... (what the pipeline does by default). */
export function nextFreeSlug(baseSlug: string, isTaken: (slug: string) => boolean): string {
  let candidate = baseSlug;
  let counter = 2;
  while (isTaken(candidate) && counter < 100) {
    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }
  return candidate;
}

/**
 * Turns what the dentist typed into a slug, or returns an error to show them.
 * Accepts a bare slug or a pasted URL/path, e.g. "/fa/treatments/composite-veneer-zaferaniyeh".
 */
export function parseSlugInput(input: string): { slug?: string; error?: string } {
  const lastSegment = input.trim().toLowerCase().replace(/\/+$/, '').split('/').pop() || '';
  const slug = lastSegment.replace(/\s+/g, '-');
  if (!SLUG_REGEX.test(slug)) {
    return { error: 'Use only English lowercase letters, numbers and single hyphens, e.g. `composite-veneer-zaferaniyeh`.' };
  }
  if (slug.length < 3 || slug.length > 60) {
    return { error: 'The URL ending must be 3 to 60 characters long.' };
  }
  if (/^page-\d+$/.test(slug) || /^treatment-[a-z0-9]+$/.test(slug)) {
    return { error: 'Please choose a descriptive URL ending, e.g. `composite-veneer-zaferaniyeh`.' };
  }
  return { slug };
}
