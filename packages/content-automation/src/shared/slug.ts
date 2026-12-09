import fs from 'fs';
import path from 'path';
import { repoRoot } from './paths.ts';

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  'home',
  'about',
  'about-us',
  'contact',
  'contact-us',
  'faq',
  'index',
  'treatments',
  'services',
  'admin',
  'api',
  'assets',
  'public',
  'drafts',
]);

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

export function slugify(value: string): string {
  const cleaned = value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  return cleaned || generateSeoSlug(value);
}

export function resolveUniqueSlug(baseSlug: string, repoRootDir = repoRoot): string {
  let candidate = baseSlug;
  let counter = 2;
  while (checkSlugCollision(candidate, repoRootDir).collides) {
    candidate = `${baseSlug}-${counter}`;
    counter += 1;
  }
  return candidate;
}

export function validateSlugFormat(slug: string): void {
  if (!slug || !SLUG_REGEX.test(slug)) {
    throw new Error(
      `Security validation error: Invalid slug format: "${slug}". Must only contain lowercase alphanumeric characters and single hyphens (^[a-z0-9]+(?:-[a-z0-9]+)*$). Path traversal is forbidden.`
    );
  }
}

export function isSlugReserved(slug: string): boolean {
  return RESERVED_SLUGS.has(slug.toLowerCase());
}

export function checkSlugCollision(slug: string, repoRootDir = repoRoot): { collides: boolean; conflictingPaths: string[] } {
  const conflictingPaths: string[] = [];

  const candidatePaths = [
    path.join(repoRootDir, 'pages', slug),
    path.join(repoRootDir, 'app', `${slug}.js`),
    path.join(repoRootDir, 'app', `${slug}.jsx`),
    path.join(repoRootDir, 'app', slug),
    path.join(repoRootDir, 'app/[lang]', `${slug}.jsx`),
    path.join(repoRootDir, 'app/[lang]', `${slug}.js`),
    path.join(repoRootDir, 'app/[lang]', slug),
    path.join(repoRootDir, 'app/[lang]/treatments', slug),
    path.join(repoRootDir, 'app/treatments', slug),
    path.join(repoRootDir, 'packages/content-automation/drafts', `${slug}.draft.json`),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      conflictingPaths.push(path.relative(repoRootDir, candidate));
    }
  }

  return {
    collides: conflictingPaths.length > 0,
    conflictingPaths,
  };
}

export function validateSlugAvailability(slug: string, repoRootDir = repoRoot): void {
  validateSlugFormat(slug);

  if (isSlugReserved(slug)) {
    throw new Error(
      `Security validation error: Slug "${slug}" is a reserved system route and cannot be used for new pages.`
    );
  }

  const { collides, conflictingPaths } = checkSlugCollision(slug, repoRootDir);
  if (collides) {
    throw new Error(
      `Slug collision error: Slug "${slug}" collides with existing website route(s): ${conflictingPaths.join(
        ', '
      )}. Please choose a distinct title or use /revise to update an existing draft.`
    );
  }
}
