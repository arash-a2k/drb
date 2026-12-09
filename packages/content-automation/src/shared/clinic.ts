import fs from 'fs';
import path from 'path';
import { repoRoot, seoGuidePath } from './paths.ts';
import type { Language } from './types.ts';

type ContactEntry = {
  telephone: string[];
  title: string;
  address: string;
  visitTimes?: string;
};

export type ClinicFacts = {
  doctor: string;
  clinicName: Record<Language, string>;
  location: string;
  /** International-format phone numbers patients can call (for cost questions and booking). */
  phoneNumbers: string[];
  address: Record<Language, string>;
};

const contactPath = path.join(repoRoot, 'translations/contact.json');

/**
 * Facts the AI may state without them appearing in the dentist's text.
 * Read from the site's shared contact file so the bot never invents or mistypes them.
 */
export function loadClinicFacts(): ClinicFacts {
  const contact = JSON.parse(fs.readFileSync(contactPath, 'utf8')) as Record<Language, ContactEntry>;
  return {
    doctor: 'Dr. Babak Khatayee (دکتر بابک ختایی), dentist and surgeon',
    clinicName: { fa: contact.fa.title, en: contact.en.title, ru: contact.ru.title },
    location: 'Zaferaniyeh (زعفرانیه), Moghadas Ardabili street (مقدس اردبیلی), Tehran',
    phoneNumbers: contact.en.telephone,
    address: { fa: contact.fa.address, en: contact.en.address, ru: contact.ru.address },
  };
}

const pricingParagraphPattern = /قیمت|هزینه|تعرفه|قسطی|اقساط|pricing|price|cost|tariff|installment/i;

/**
 * The SEO guide recommends price tables and installment keywords. The clinic does not publish prices,
 * so those paragraphs are removed before the guide is shown to the model.
 */
export function loadSeoGuideWithoutPricing(): string {
  const guide = fs.readFileSync(seoGuidePath, 'utf8');
  return guide
    .split(/\n\s*\n/)
    .filter((paragraph) => !pricingParagraphPattern.test(paragraph))
    .join('\n\n');
}
