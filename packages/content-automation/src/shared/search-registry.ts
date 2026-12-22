import fs from 'fs';
import path from 'path';
import { repoRoot } from './paths.ts';
import { SEO_TARGETS } from './seo-targets.ts';

/** A search that an existing page already aims at; a new page should not compete with it. */
export type TakenSearch = {
  /** Persian URL of the page that owns the search, e.g. /fa/treatments/dental-laminates. */
  page: string;
  /** What the page is: "treatment" pages own one treatment; "general" pages (home, about, ...) the clinic as a whole. */
  role: 'treatment' | 'general';
  /** The page's Persian SEO title, as published. */
  seoTitle?: string;
  /** Its main Search Console phrase, when seo-targets.ts has one. */
  primaryPhrase?: string;
};

/** Pages outside app/[lang]/treatments whose SEO titles live in pages/<name>/<name>.json. */
const GENERAL_PAGES: Array<{ file: string; page: string }> = [
  { file: 'pages/home/home.json', page: '/fa/' },
  { file: 'pages/about/about.json', page: '/fa/about-us' },
  { file: 'pages/faq/faq.json', page: '/fa/faq' },
  { file: 'pages/contact/contact.json', page: '/fa/contact-us' },
];

function readFaSeoTitle(filePath: string): string | undefined {
  try {
    const json = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { fa?: { seoTitle?: unknown } };
    const title = json.fa?.seoTitle;
    return typeof title === 'string' && title.trim() ? title.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The JSON a treatment page really renders: the one its index.jsx imports. Folder and file names do not
 * always match (the implants page imports ../dental-laminates/dental-implants.json and vice versa).
 */
function contentJsonFor(dir: string): string | undefined {
  const indexFile = ['index.jsx', 'index.js'].map((name) => path.join(dir, name)).find((file) => fs.existsSync(file));
  if (indexFile) {
    const imported = fs.readFileSync(indexFile, 'utf8').match(/from\s+['"]([^'"]+\.json)['"]/);
    if (imported) {
      const file = path.resolve(dir, imported[1]);
      if (fs.existsSync(file)) return file;
    }
  }
  const local = fs.readdirSync(dir).find((name) => name.endsWith('.json'));
  return local ? path.join(dir, local) : undefined;
}

/**
 * Searches the site's live pages already target, read from the repository so the list is never out of date:
 * every treatment page's Persian SEO title (plus its Search Console phrase) and the general pages' titles.
 * The page being created or revised (ownSlug) is left out.
 */
export function loadTakenSearches(ownSlug: string, repoRootDir = repoRoot): TakenSearch[] {
  const taken: TakenSearch[] = [];
  const treatmentsDir = path.join(repoRootDir, 'app/[lang]/treatments');
  if (fs.existsSync(treatmentsDir)) {
    for (const slug of fs.readdirSync(treatmentsDir).sort()) {
      if (slug === ownSlug) continue;
      const dir = path.join(treatmentsDir, slug);
      if (!fs.statSync(dir).isDirectory()) continue;
      // Redirect-only folders (e.g. an old URL) have no content JSON and own no search.
      const jsonFile = contentJsonFor(dir);
      if (!jsonFile) continue;
      const seoTitle = readFaSeoTitle(jsonFile);
      const primaryPhrase = SEO_TARGETS[slug]?.primary;
      if (!seoTitle && !primaryPhrase) continue;
      taken.push({ page: `/fa/treatments/${slug}`, role: 'treatment', ...(seoTitle ? { seoTitle } : {}), ...(primaryPhrase ? { primaryPhrase } : {}) });
    }
  }
  for (const { file, page } of GENERAL_PAGES) {
    const seoTitle = readFaSeoTitle(path.join(repoRootDir, file));
    if (seoTitle) taken.push({ page, role: 'general', seoTitle });
  }
  return taken;
}
