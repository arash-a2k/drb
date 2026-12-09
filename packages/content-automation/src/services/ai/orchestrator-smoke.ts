#!/usr/bin/env node

/**
 * Offline contract checks for the page-generation pipeline (no API calls).
 * Each scenario scripts the model's replies per step and asserts how the orchestrator reacts.
 */

import { generatePageDraft, type AiCompletionRequest, type AiModelClient, type AiTask } from './orchestrator.ts';
import { searchTargetsForSlug } from '../../shared/seo-targets.ts';
import { generateSeoSlug } from '../../shared/slug.ts';
import { findNameMisspellings, findPricingViolations, measureOverlap } from './content-guards.ts';
import { loadSeoGuideWithoutPricing } from '../../shared/clinic.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

const SOURCE_TEXT = [
  'کامپوزیت ونیر روشی برای اصلاح فرم و رنگ دندان های جلو است.',
  'در این روش لایه نازکی از کامپوزیت روی دندان قرار می گیرد و معمولا نیازی به تراش زیاد دندان نیست.',
  'درمان معمولا در یک جلسه انجام می شود.',
  'برای ماندگاری بهتر باید بهداشت دهان را رعایت کنید و از جویدن اجسام سخت خودداری کنید.',
].join(' ');

type Reply = unknown | ((request: AiCompletionRequest) => unknown);

/** Returns scripted replies per task, in order; the last reply repeats. Records every request. */
class ScriptedClient implements AiModelClient {
  readonly requests: AiCompletionRequest[] = [];
  private readonly script: Partial<Record<AiTask, Reply[]>>;

  constructor(script: Partial<Record<AiTask, Reply[]>>) {
    this.script = script;
  }

  async completeJson(request: AiCompletionRequest): Promise<string> {
    this.requests.push(request);
    const replies = this.script[request.task];
    if (!replies?.length) throw new Error(`No scripted reply for ${request.task}`);
    const calls = this.requests.filter((r) => r.task === request.task).length;
    const reply = replies[Math.min(calls, replies.length) - 1];
    return JSON.stringify(typeof reply === 'function' ? (reply as (r: AiCompletionRequest) => unknown)(request) : reply);
  }

  calls(task: AiTask): AiCompletionRequest[] {
    return this.requests.filter((r) => r.task === task);
  }
}

const classifierReply = {
  pageType: 'content-with-image-grid',
  navPlacement: 'treatments',
  reason: 'Dental service content with an image.',
  confidence: 'high',
};

const cleanReview = { unsupportedClaims: [], pricingContent: [], missingSourcePoints: [], meaningChanges: [] };

function persianPage(overrides: Record<string, unknown> = {}) {
  return {
    title: 'کامپوزیت ونیر زعفرانیه',
    seoTitle: 'کامپوزیت ونیر زعفرانیه | دکتر ختایی',
    seoDescription: 'کامپوزیت ونیر برای اصلاح فرم و رنگ دندان های جلو در مطب دکتر بابک ختایی در زعفرانیه.',
    intro: 'کامپوزیت ونیر روشی برای اصلاح فرم و رنگ دندان های جلو است.',
    targetKeywords: ['کامپوزیت ونیر زعفرانیه'],
    sections: [
      {
        id: 'Procedure Steps!',
        title: 'کامپوزیت ونیر چگونه انجام می شود؟',
        content: 'در این روش لایه نازکی از کامپوزیت روی دندان قرار می گیرد و معمولا نیازی به تراش زیاد دندان نیست. درمان معمولا در یک جلسه انجام می شود.',
        bold: ['کامپوزیت', 'phrase not in content'],
      },
      {
        id: 'aftercare',
        title: 'مراقبت بعد از درمان',
        content: 'برای ماندگاری بهتر باید بهداشت دهان را رعایت کنید و از جویدن اجسام سخت خودداری کنید.',
        bold: [],
      },
    ],
    faq: [],
    imageAltTextBrief: ['نمونه کامپوزیت ونیر دندان های جلو'],
    ...overrides,
  };
}

function translationReply(request: AiCompletionRequest) {
  const input = request.input as { persianContent: { sections: Array<{ id: string }> } };
  const sections = (lang: string) => input.persianContent.sections.map((section) => ({
    id: `${lang}-changed-id`,
    title: `${lang} heading`,
    content: `${lang} content`,
    bold: [],
  }));
  const page = (lang: string) => ({
    // The translator tries to "improve" the Persian too; the orchestrator must ignore that.
    title: `${lang} composite veneers`,
    seoTitle: `${lang} composite veneers | Dr. Khatayee`,
    seoDescription: `${lang} composite veneers in Zaferaniyeh.`,
    intro: `${lang} intro`,
    sections: sections(lang),
    faq: [],
  });
  return {
    en: page('en'),
    ru: page('ru'),
    imageAlt: [{ fa: 'نمونه کامپوزیت ونیر', en: 'Composite veneer example', ru: 'Пример композитных виниров' }],
  };
}

const baseInput = {
  slug: 'composite-veneers-smoke',
  pageTitle: 'کامپوزیت ونیر',
  sourceLanguage: 'fa' as const,
  sourceText: SOURCE_TEXT,
  images: [{ src: '/assets/images/generated/composite-veneers-smoke/hero.webp', altHint: 'کامپوزیت ونیر' }],
};

async function scenarioPreserveHappyPath(): Promise<void> {
  const client = new ScriptedClient({
    'classify-page-type': [classifierReply],
    'seo-light-edit': [persianPage()],
    'fidelity-check': [cleanReview],
    'translate-page': [translationReply],
  });
  const { draft, report } = await generatePageDraft({ ...baseInput, contentMode: 'preserve' }, client);

  assert(draft.contentMode === 'preserve', 'draft records the content mode');
  assert(draft.sourceText === SOURCE_TEXT, 'draft keeps the dentist\'s source text');
  assert(client.calls('seo-light-edit').length === 1 && client.calls('seo-page-optimizer').length === 0, 'preserve mode uses the light-edit prompt');
  assert(draft.content.fa.sections[0].id === 'procedure-steps', 'section ids are normalised to slugs');
  assert(!draft.content.fa.sections[0].bold?.includes('phrase not in content'), 'bold phrases missing from the text are dropped');
  assert(draft.content.fa.title === 'کامپوزیت ونیر زعفرانیه', 'Persian page is copied by code, not by the translator');
  assert(draft.content.en.sections[0].id === draft.content.fa.sections[0].id, 'translated section ids are aligned to Persian ids');
  assert(report.reviewWarnings.length === 0 && report.fidelityRounds === 1, 'clean review needs one round');
  assert((report.overlap?.retention ?? 0) >= 0.95, 'overlap report is produced for Persian sources');
  assert(draft.content.fa.sections.every((s) => s.id !== 'pricing-guidance'), 'no pricing section is added');

  const writeInput = client.calls('seo-light-edit')[0].input as { seoGuide: string; clinicFacts: { phoneNumbers: string[] } };
  assert(!/قیمت|Pricing|اقساط|قسطی/i.test(writeInput.seoGuide), 'pricing advice is filtered out of the SEO guide sent to the model');
  assert(writeInput.clinicFacts.phoneNumbers.includes('+982122728768'), 'phone numbers come from translations/contact.json');
  assert(client.requests.every((r) => r.schema), 'every step requests structured output');
}

async function scenarioPricingIsRejectedWithFeedback(): Promise<void> {
  const pricedPage = persianPage({
    sections: [
      ...persianPage().sections,
      { id: 'cost', title: 'هزینه کامپوزیت', content: 'قیمت کامپوزیت ونیر ۱۴۰۵ از ۳ میلیون تومان شروع می شود.', bold: [] },
    ],
  });
  const client = new ScriptedClient({
    'classify-page-type': [classifierReply],
    'seo-page-optimizer': [pricedPage, persianPage()],
    'fidelity-check': [cleanReview],
    'translate-page': [translationReply],
  });
  const { draft } = await generatePageDraft({ ...baseInput, contentMode: 'rewrite' }, client);
  const writes = client.calls('seo-page-optimizer');
  assert(writes.length === 2, 'priced output is retried');
  assert(writes[1].feedback?.includes('pricing'), 'retry tells the model why it was rejected');
  assert(findPricingViolations(draft.content.fa.sections.map((s) => s.content)).length === 0, 'final page has no pricing');
}

async function scenarioPreserveRejectsHeavyRewrite(): Promise<void> {
  const rewritten = persianPage({
    intro: 'لبخند زیبا با جدیدترین متدهای زیبایی دندان در مطب ما به دست می آید.',
    sections: [
      {
        id: 'overview',
        title: 'معرفی',
        content: 'ونیرهای کامپوزیتی یکی از محبوب ترین راهکارهای زیبایی هستند که ظاهر لبخند شما را به شکل چشمگیری متحول می کنند و اعتماد به نفس شما را افزایش می دهند.',
        bold: [],
      },
    ],
  });
  const client = new ScriptedClient({
    'classify-page-type': [classifierReply],
    'seo-light-edit': [rewritten],
    'fidelity-check': [cleanReview],
    'translate-page': [translationReply],
  });
  let failed = false;
  try {
    await generatePageDraft({ ...baseInput, contentMode: 'preserve' }, client, { maxRetries: 1 });
  } catch (error) {
    failed = /changed the dentist's text too much/.test(String(error));
  }
  assert(failed, 'Light Touch rejects output that rewrites the dentist\'s text');
  assert(client.calls('seo-light-edit')[1]?.feedback?.includes('words were kept'), 'overlap failure is fed back to the model');
}

async function scenarioFidelityLoopRewritesThenWarns(): Promise<void> {
  const flagged = {
    ...cleanReview,
    unsupportedClaims: [{ quote: 'بدون درد', reason: 'The dentist never says the treatment is painless.', needsFix: true }],
    // Noise the live reviewer produced: notes that need no fix, and pricing left out on purpose.
    meaningChanges: [{ quote: 'انتخاب به دوام بستگی دارد', reason: 'Budget was dropped on purpose; no fix needed.', needsFix: false }],
    missingSourcePoints: [{ point: 'Composite is cheaper', aboutPricing: true }],
  };
  const client = new ScriptedClient({
    'classify-page-type': [classifierReply],
    'seo-page-optimizer': [persianPage()],
    'fidelity-check': [flagged],
    'translate-page': [translationReply],
  });
  const { report } = await generatePageDraft({ ...baseInput, contentMode: 'rewrite' }, client);
  const writes = client.calls('seo-page-optimizer');
  assert(writes.length === 2, 'reviewer issues trigger one rewrite');
  const secondInput = writes[1].input as { reviewerFeedback?: string[]; previousAttempt?: unknown };
  assert(secondInput.reviewerFeedback?.[0]?.includes('بدون درد') && secondInput.previousAttempt, 'rewrite receives the reviewer\'s findings and the previous attempt');
  assert(report.reviewWarnings.length === 1 && report.fidelityRounds === 2, 'issues left after the last round are reported, not hidden');
}

function checkGuards(): void {
  assert(findPricingViolations(['برای اطلاع از هزینه با +982122728768 تماس بگیرید.']).length === 0, 'call-the-office sentence is allowed');
  assert(findPricingViolations(['Treatment takes 2 sessions. For cost information, call us.']).length === 0, 'numbers unrelated to cost are allowed');
  assert(findPricingViolations(['برای اطلاع از هزینه درمان و دریافت وقت مشاوره با مطب تماس بگیرید.']).length === 0, 'Persian call-the-office sentence is allowed');
  assert(findPricingViolations(['نگران درد نباشید؛ درمان با بی حسی موضعی انجام می شود.']).length === 0, 'words containing pricing words (نگران) are not flagged');
  assert(findPricingViolations(['لمینت گران است']).length === 1, 'گران is flagged as a standalone word');
  assert(findPricingViolations(['Лечение начинается с оценки зубов. Для информации о стоимости позвоните в клинику.']).length === 0, 'Russian call-the-office sentence is allowed');
  assert(findPricingViolations(['Пациенты из Европы и Ближнего Востока.']).length === 0, 'Европа (Europe) is not the euro');
  assert(searchTargetsForSlug('dental-laminates-2')?.primary === 'لمینت دندان زعفرانیه', 'numbered slugs use their base slug\'s search targets');
  assert(searchTargetsForSlug('smile-makeover') === undefined, 'slugs without Search Console data have no targets');
  assert(generateSeoSlug('بهترین دکتر پروتز فک') === 'dental-prosthetics', 'پروتز فک maps to the prosthetics page');
  assert(generateSeoSlug('درمان لثه') === 'gum-treatment', 'درمان لثه maps to the gum page');
  assert(generateSeoSlug('ایمپلنت و پروتز') === 'dental-implants', 'implant titles still map to implants');
  assert(findNameMisspellings(['کامپوزیت ونیر دندان زعفرانیه | دکتر خطایی']).length === 1, 'misspelled doctor name is caught');
  assert(findNameMisspellings(['کامپوزیت دندان زعفرانیه | دکتر ختایی']).length === 0, 'correct doctor name passes');
  assert(findPricingViolations(['Implant treatment usually takes 2 to 4 months. For information about the cost of treatment, please call the office: +982122728768.']).length === 0, 'English call-the-office sentence with a duration is allowed');
  for (const priced of [
    'انتخاب نهایی به رنگ مورد نظر و بودجه بیمار بستگی دارد', 'هزینه ایمپلنت دندان به برند ایمپلنت بستگی دارد',
    'the final choice depends on desired shade and budget', 'Dental implant cost depends on brand',
    'Цена композитного винира зависит от количества зубов', 'Композитные виниры более доступные', 'лечение по доступным ценам',
    'قیمت لمینت دندان ۱۴۰۵', 'ایمپلنت قسطی', 'an affordable option', 'от 300 евро', '۲ میلیون تومان',
    'کامپوزیت ونیر هزینه کمتری دارد', 'گزینه اقتصادی‌تر است', 'composite veneers cost less', 'a more economical option',
    'стоят дешевле', 'более доступны по цене',
  ]) {
    assert(findPricingViolations([priced]).length === 1, `pricing is detected: ${priced}`);
  }
  const overlap = measureOverlap('این درمان در یک جلسه انجام میشود.', ['این درمان در یک جلسه انجام می‌شود.']);
  assert(overlap.retention === 1, 'half-space spelling variants count as the same word');
  assert(!/Structured Pricing Data/.test(loadSeoGuideWithoutPricing()), 'SEO guide pricing paragraph is removed');
}

async function main(): Promise<void> {
  checkGuards();
  await scenarioPreserveHappyPath();
  await scenarioPricingIsRejectedWithFeedback();
  await scenarioPreserveRejectsHeavyRewrite();
  await scenarioFidelityLoopRewritesThenWarns();
  console.log('Orchestrator contract checks passed.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
