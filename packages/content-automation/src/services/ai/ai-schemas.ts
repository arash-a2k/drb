/**
 * JSON schemas for structured outputs (`output_config.format`). The API guarantees the model's reply
 * matches these, so parsing never fails on stray prose or code fences.
 * Structured outputs require `additionalProperties: false` on every object and do not support
 * length constraints; lengths are checked in code instead.
 */

type Schema = Record<string, unknown>;

const stringArray: Schema = { type: 'array', items: { type: 'string' } };

const sectionSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'title', 'content', 'bold'],
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    content: { type: 'string' },
    bold: stringArray,
  },
};

const faqSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['question', 'answer'],
  properties: {
    question: { type: 'string' },
    answer: { type: 'string' },
  },
};

export const pageContentSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'seoTitle', 'seoDescription', 'intro', 'sections', 'faq'],
  properties: {
    title: { type: 'string' },
    seoTitle: { type: 'string' },
    seoDescription: { type: 'string' },
    intro: { type: 'string' },
    sections: { type: 'array', items: sectionSchema },
    faq: { type: 'array', items: faqSchema },
  },
};

const imageAltSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['fa', 'en', 'ru'],
  properties: {
    fa: { type: 'string' },
    en: { type: 'string' },
    ru: { type: 'string' },
  },
};

export const classifierSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['pageType', 'navPlacement', 'reason', 'confidence'],
  properties: {
    pageType: {
      type: 'string',
      enum: ['single-column', 'two-column', 'hero-with-sections', 'content-with-image-grid', 'solo-image-content-lines', 'gallery-only', 'treatment'],
    },
    navPlacement: { type: 'string', enum: ['none', 'main', 'treatments'] },
    reason: { type: 'string' },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  },
};

/** Persian page produced by either writing mode (SEO Rewrite or Light Touch). */
export const persianPageSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'seoTitle', 'seoDescription', 'intro', 'targetKeywords', 'sections', 'faq', 'imageAltTextBrief'],
  properties: {
    title: { type: 'string' },
    seoTitle: { type: 'string' },
    seoDescription: { type: 'string' },
    intro: { type: 'string' },
    targetKeywords: stringArray,
    sections: { type: 'array', items: sectionSchema },
    faq: { type: 'array', items: faqSchema },
    imageAltTextBrief: stringArray,
  },
};

const quotedIssueSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['quote', 'reason', 'needsFix'],
  properties: {
    quote: { type: 'string' },
    reason: { type: 'string' },
    needsFix: { type: 'boolean' },
  },
};

const missingPointSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['point', 'aboutPricing'],
  properties: {
    point: { type: 'string' },
    aboutPricing: { type: 'boolean' },
  },
};

export const fidelityCheckSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['unsupportedClaims', 'pricingContent', 'missingSourcePoints', 'meaningChanges'],
  properties: {
    unsupportedClaims: { type: 'array', items: quotedIssueSchema },
    pricingContent: { type: 'array', items: quotedIssueSchema },
    missingSourcePoints: { type: 'array', items: missingPointSchema },
    meaningChanges: { type: 'array', items: quotedIssueSchema },
  },
};

export const translationSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['en', 'ru', 'imageAlt'],
  properties: {
    en: pageContentSchema,
    ru: pageContentSchema,
    imageAlt: { type: 'array', items: imageAltSchema },
  },
};

export const revisionSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['changeSummary', 'content', 'imageAlt'],
  properties: {
    changeSummary: { type: 'string' },
    content: {
      type: 'object',
      additionalProperties: false,
      required: ['fa', 'en', 'ru'],
      properties: { fa: pageContentSchema, en: pageContentSchema, ru: pageContentSchema },
    },
    imageAlt: { type: 'array', items: imageAltSchema },
  },
};

/** Does the new page's SEO title aim at a search another page already owns? */
export const seoOverlapCheckSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['overlaps'],
  properties: {
    overlaps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'reason'],
        properties: {
          page: { type: 'string' },
          reason: { type: 'string' },
        },
      },
    },
  },
};

/** A replacement SEO title in every language. */
export const seoTitleFixSchema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['seoTitle'],
  properties: {
    seoTitle: imageAltSchema,
  },
};
