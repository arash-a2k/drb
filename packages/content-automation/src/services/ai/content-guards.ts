import type { PageContentDraft } from '../../shared/types.ts';

/**
 * Deterministic checks that run on AI output before it is accepted.
 * They exist because prompt rules alone are not reliable enough for medical content:
 * - no pricing guidance of any kind (the clinic does not publish prices);
 * - in "preserve" mode, the output must stay close to the dentist's own words.
 */

const DIGIT = '[0-9۰-۹٠-٩]';
const NOT_LETTER_BEFORE = '(?<![\\p{L}])';

// Phone numbers are allowed (the "call the office" call to action), so strip them first.
const phoneNumberPattern = new RegExp(`(?:\\+|00)?${DIGIT}[${DIGIT.slice(1, -1)}\\s\\-()]{6,}${DIGIT}`, 'gu');

const currencyPattern = new RegExp(
  [
    'تومان', 'تومن', 'ریال',
    '\\$', '€', '£',
    `${NOT_LETTER_BEFORE}(?:usd|eur|dollars?|euros?|tomans?|rials?)(?![\\p{L}])`,
    // евро(?!п): the currency, not Европа (Europe)
    `${NOT_LETTER_BEFORE}(?:руб|доллар|евро(?!п))`,
  ].join('|'),
  'iu',
);

const pricingPhrasePattern = new RegExp(
  [
    // Cheapness / value claims and cost comparisons ("costs less than laminates")
    'ارزان', 'مقرون\\s*به\\s*صرفه', 'قیمت\\s*مناسب', 'تخفیف', 'اقتصادی', 'کم\\s*هزینه', `${NOT_LETTER_BEFORE}گران`,
    '(?:هزینه|قیمت)[^.!?؟\\n]{0,40}?(?:کمتر|بیشتر|زیاد|بالا|پایین|مناسب)',
    `${NOT_LETTER_BEFORE}(?:cheap(?:er|est)?|affordable|inexpensive|expensive|economical|cost[- ]effective|low[- ]cost|lower[- ]cost|budget[- ]friendly|discounts?)(?![\\p{L}])`,
    `${NOT_LETTER_BEFORE}costs?\\s+(?:less|more)(?![\\p{L}])`,
    `${NOT_LETTER_BEFORE}(?:дешев|недорог|дорож|дорог[оа]|скидк|бюджет|экономичн|доступн\\S*\\s+(?:по\\s+цен|вариант)|(?:более|менее)\\s+доступн|по\\s+доступн\\S*\\s+цен)`,
    // Budget as a factor in choosing treatment
    'بودجه', `${NOT_LETTER_BEFORE}budgets?(?![\\p{L}])`,
    // What the cost depends on ("the price depends on the number of teeth")
    '(?:هزینه|قیمت)[^.!?؟\\n]{0,60}?(?:بستگی|وابسته|تعیین\\s*می\\s*شود)',
    `${NOT_LETTER_BEFORE}(?:costs?|prices?|fees?)(?![\\p{L}])[^.!?\\n]{0,60}?${NOT_LETTER_BEFORE}(?:depends?|varies|vary)(?![\\p{L}])`,
    `${NOT_LETTER_BEFORE}(?:стоимост|цен[аеуыо])[^.!?\\n]{0,60}?завис`,
    // Financing / installments
    'قسطی', 'اقساط',
    `${NOT_LETTER_BEFORE}(?:installments?|instalments?|financing|payment plans?)(?![\\p{L}])`,
    `${NOT_LETTER_BEFORE}рассрочк`,
  ].join('|'),
  'iu',
);

const priceWord = `(?:قیمت|هزینه|تعرفه|${NOT_LETTER_BEFORE}(?:price[sd]?|pricing|costs?|fees?|tariffs?)(?![\\p{L}])|${NOT_LETTER_BEFORE}(?:стоимост|цен[аеуыо]|тариф))`;
// A price word and a number in the same sentence, close together, reads as a price ("قیمت لمینت ۱۴۰۵", "cost from 300").
const priceNearNumberPattern = new RegExp(
  `${priceWord}[^.!?؟\\n]{0,30}${DIGIT}|${DIGIT}[^.!?؟\\n]{0,30}${priceWord}`,
  'iu',
);

export function collectVisibleText(content: Partial<PageContentDraft>): string[] {
  const parts: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) parts.push(value);
  };
  push(content.title);
  push(content.seoTitle);
  push(content.seoDescription);
  push(content.intro);
  for (const section of content.sections || []) {
    push(section.title);
    push(section.content);
    for (const phrase of section.bold || []) push(phrase);
  }
  for (const item of content.faq || []) {
    push(item.question);
    push(item.answer);
  }
  for (const table of content.tables || []) {
    push(table.title);
    push(table.description);
    for (const column of table.columns || []) push(column.label);
    for (const row of table.rows || []) for (const cell of Object.values(row)) push(cell);
  }
  return parts;
}

function snippetAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 25);
  const end = Math.min(text.length, index + length + 25);
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
}

/** Returns human-readable snippets of any pricing guidance found; empty when clean. */
export function findPricingViolations(texts: string[]): string[] {
  const violations: string[] = [];
  for (const raw of texts) {
    const text = raw.replace(phoneNumberPattern, ' ');
    for (const pattern of [currencyPattern, pricingPhrasePattern, priceNearNumberPattern]) {
      const match = pattern.exec(text);
      if (match) {
        violations.push(snippetAround(text, match.index, match[0].length));
        break;
      }
    }
  }
  return [...new Set(violations)];
}

export function assertNoPricing(texts: string[], label: string): void {
  const violations = findPricingViolations(texts);
  if (violations.length) {
    throw new Error(
      `${label} contains pricing guidance, which is not allowed. Remove every price, number tied to cost, currency, discount, `
      + `installment or affordability claim; for anything about cost, only tell the patient to call the office. Offending text: `
      + violations.map((v) => `"${v}"`).join('; '),
    );
  }
}

// The doctor's surname is ختایی (Khatayee). خطایی is a common misspelling that
// models reproduce from search queries; it must never be published.
const nameMisspellingPattern = /خطایی|خطائی/u;

export function findNameMisspellings(texts: string[]): string[] {
  return texts.filter((text) => nameMisspellingPattern.test(text)).map((text) => text.slice(0, 80));
}

export function assertClinicNameSpelling(texts: string[], label: string): void {
  const misspelled = findNameMisspellings(texts);
  if (misspelled.length) {
    throw new Error(
      `${label} misspells the doctor's name: write "ختایی" (دکتر بابک ختایی), never "خطایی". Offending text: `
      + misspelled.map((v) => `"${v}"`).join('; '),
    );
  }
}

/** Every rule a page must pass before it is published: no pricing, correct clinic name. */
export function assertPublishable(texts: string[], label: string): void {
  assertNoPricing(texts, label);
  assertClinicNameSpelling(texts, label);
}

// ---------------------------------------------------------------------------
// Preserve-mode overlap check
// ---------------------------------------------------------------------------

export const PRESERVE_MIN_RETENTION = 0.8;
export const PRESERVE_ADDED_WORDS_BASE = 40;
export const PRESERVE_ADDED_WORDS_RATIO = 0.25;

export function normalizeForComparison(text: string): string {
  return text
    .normalize('NFC')
    .replace(/ي/g, 'ی') // Arabic yeh -> Persian yeh
    .replace(/ك/g, 'ک') // Arabic kaf -> Persian keheh
    .replace(/[ً-ٰٟ]/g, '') // Arabic diacritics
    .replace(/[\u200C\u200D]/g, '') // ZWNJ / ZWJ: 'می‌شود' and 'میشود' count as the same word
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase();
}

export function tokenize(text: string): string[] {
  return (normalizeForComparison(text).match(/[\p{L}\p{N}]+/gu) || []).filter((token) => token.length >= 2);
}

function countTokens(tokens: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  return counts;
}

export type OverlapReport = {
  sourceWords: number;
  outputWords: number;
  /** Share of the source's words that are still present in the output (0..1). */
  retention: number;
  /** Words in the output that were not in the source. */
  addedWords: number;
  allowedAddedWords: number;
};

export function measureOverlap(sourceText: string, outputTexts: string[]): OverlapReport {
  const sourceTokens = tokenize(sourceText);
  const outputTokens = tokenize(outputTexts.join('\n'));
  const sourceCounts = countTokens(sourceTokens);
  const outputCounts = countTokens(outputTokens);

  let shared = 0;
  for (const [token, count] of sourceCounts) {
    shared += Math.min(count, outputCounts.get(token) || 0);
  }

  return {
    sourceWords: sourceTokens.length,
    outputWords: outputTokens.length,
    retention: sourceTokens.length ? shared / sourceTokens.length : 1,
    addedWords: outputTokens.length - shared,
    allowedAddedWords: Math.round(PRESERVE_ADDED_WORDS_BASE + PRESERVE_ADDED_WORDS_RATIO * sourceTokens.length),
  };
}

/** Body text the reader sees (SEO metadata is excluded: it is allowed to be new). */
export function collectBodyText(content: Partial<PageContentDraft>): string[] {
  return collectVisibleText({
    title: content.title,
    intro: content.intro,
    sections: (content.sections || []).map((section) => ({ ...section, bold: [] })),
    faq: content.faq,
  });
}

export function assertPreservesSource(sourceText: string, content: Partial<PageContentDraft>): OverlapReport {
  const report = measureOverlap(sourceText, collectBodyText(content));
  const problems: string[] = [];
  if (report.retention < PRESERVE_MIN_RETENTION) {
    problems.push(
      `only ${Math.round(report.retention * 100)}% of the dentist's words were kept (minimum ${Math.round(PRESERVE_MIN_RETENTION * 100)}%): `
      + 'put back the original sentences you rephrased or removed',
    );
  }
  if (report.addedWords > report.allowedAddedWords) {
    problems.push(
      `${report.addedWords} new words were added (maximum ${report.allowedAddedWords} for a source of ${report.sourceWords} words): `
      + 'remove added sentences and keep new wording to short headings and a few keywords',
    );
  }
  if (problems.length) {
    throw new Error(`Light Touch output changed the dentist's text too much: ${problems.join('; ')}.`);
  }
  return report;
}
