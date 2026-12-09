#!/usr/bin/env node
// Writes sitemap.xml and robots.txt into the static export.
//
// The sitemap is built from the exported HTML itself: every page that declares
// a canonical URL is listed (redirect pages, which carry a meta refresh, are
// skipped), and language versions of the same page are linked with hreflang.
// Preview builds (EXPO_PUBLIC_PREVIEW=1) get a robots.txt that blocks crawling.
//
// Usage: node scripts/generate-seo-files.mjs [distDir]

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SITE_URL = 'https://dr-khatayee.com';
const LANGUAGES = ['fa', 'en', 'ru'];
const DEFAULT_LANGUAGE = 'fa';

const distDir = process.argv[2] || 'dist';
const isPreview = process.env.EXPO_PUBLIC_PREVIEW === '1';

function listHtmlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listHtmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

function canonicalOf(html) {
  if (/http-equiv="refresh"/i.test(html)) return null;
  if (/name="robots" content="[^"]*noindex/i.test(html)) return null;
  const match = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/i);
  return match ? match[1] : null;
}

function escapeXml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// path without language -> { fa: url, en: url, ru: url }
const pages = new Map();
for (const file of listHtmlFiles(distDir)) {
  const canonical = canonicalOf(readFileSync(file, 'utf8'));
  if (!canonical || !canonical.startsWith(SITE_URL)) continue;
  const path = canonical.slice(SITE_URL.length);
  const [lang, ...rest] = path.split('/').filter(Boolean);
  if (!LANGUAGES.includes(lang)) {
    console.warn(`sitemap: skipping ${relative(distDir, file)} (canonical ${canonical} has no language)`);
    continue;
  }
  const key = rest.length ? `/${rest.join('/')}` : '';
  if (!pages.has(key)) pages.set(key, {});
  pages.get(key)[lang] = canonical;
}

const keys = [...pages.keys()].sort((a, b) => a.length - b.length || a.localeCompare(b));
const urls = keys.flatMap((key) => {
  const versions = pages.get(key);
  const alternates = LANGUAGES.filter((lang) => versions[lang])
    .map((lang) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${escapeXml(versions[lang])}"/>`);
  if (versions[DEFAULT_LANGUAGE]) {
    alternates.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(versions[DEFAULT_LANGUAGE])}"/>`);
  }
  return LANGUAGES.filter((lang) => versions[lang]).map((lang) => [
    '  <url>',
    `    <loc>${escapeXml(versions[lang])}</loc>`,
    ...alternates,
    '  </url>',
  ].join('\n'));
});

const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...urls,
  '</urlset>',
  '',
].join('\n');

const robots = isPreview
  ? 'User-agent: *\nDisallow: /\n'
  : `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;

writeFileSync(join(distDir, 'sitemap.xml'), sitemap);
writeFileSync(join(distDir, 'robots.txt'), robots);
console.log(`Wrote sitemap.xml (${urls.length} URLs) and robots.txt${isPreview ? ' (preview: crawling blocked)' : ''} to ${distDir}`);
