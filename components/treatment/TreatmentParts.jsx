import React from 'react';
import { usePathname } from 'expo-router';
import { useLanguage } from '../../hooks';
import { ContentSection, DataTable } from '../common';
import * as strings from './treatment.json';
import * as header from '../header/header.json';

// Main clinic line, as listed in translations/contact.json and the footer.
export const PHONE_TEL = '+982122728768';
export const PHONE_DISPLAY = '021-22728768';

export function useTreatmentText() {
  const { lang = 'fa' } = useLanguage() || {};
  return { lang, t: strings[lang] || strings.en };
}

const PhoneIcon = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
  </svg>
);

function Breadcrumbs({ title }) {
  const { lang, t } = useTreatmentText();
  // Breadcrumb shows the short name: the part of the page title before "|".
  const current = (title || '').split('|')[0].trim();
  return (
    <nav aria-label="breadcrumb" className="mb-3 sm:mb-4 text-xs sm:text-sm text-slate-500">
      <ol className="flex flex-wrap items-center gap-1.5">
        <li><a href={`/${lang}/`} className="hover:text-slate-900 hover:underline">{t.home}</a></li>
        <li aria-hidden="true">›</li>
        <li>{t.treatments}</li>
        <li aria-hidden="true">›</li>
        <li aria-current="page" className="font-medium text-slate-700">{current}</li>
      </ol>
    </nav>
  );
}

/**
 * Treatment hero. Photos keep their own shape (portraits of the doctor stay
 * portrait), capped in height and cropped from the top.
 */
export function TreatmentHero({ title, intro, image, imageAlt }) {
  const { lang, t } = useTreatmentText();
  const heroImg = (className) => (
    <img src={image} alt={imageAlt || title} className={className} />
  );

  return (
    <section className="relative overflow-hidden pt-6 pb-8 sm:pt-10 sm:pb-12 md:pt-14 md:pb-16 bg-gradient-to-b from-slate-100/80 via-white to-slate-50/60 border-b border-slate-200/70">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:grid lg:grid-cols-12 lg:gap-10 xl:gap-14 lg:items-center">
          <div className="lg:col-span-7 flex flex-col items-start text-start">
            <Breadcrumbs title={title} />
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-yellow-50 border border-yellow-200/80 text-yellow-900 text-xs sm:text-sm font-medium mb-3 sm:mb-4 shadow-xs">
              <span>{t.badge}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-slate-950 tracking-tight leading-snug sm:leading-tight mb-3 sm:mb-4">
              {title}
            </h1>

            <div className="w-full my-4 sm:my-5 lg:hidden">
              <div className="relative mx-auto max-w-md overflow-hidden rounded-2xl bg-slate-200 shadow-md border-2 border-white ring-1 ring-slate-200/80">
                {heroImg('w-full h-auto max-h-[26rem] object-cover object-top')}
              </div>
            </div>

            {intro ? (
              <p className="text-base sm:text-lg md:text-xl text-slate-600 leading-relaxed mb-6 max-w-2xl">
                {intro}
              </p>
            ) : null}

            <div className="w-full sm:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 mt-1">
              <a
                href={`/${lang}/contact-us`}
                className="inline-flex items-center justify-center min-h-[48px] px-6 py-3.5 rounded-xl font-bold text-white bg-slate-950 hover:bg-slate-800 shadow-md active:scale-[0.98] transition-all text-center text-sm sm:text-base"
              >
                {t.consult}
              </a>
              <a
                href={`tel:${PHONE_TEL}`}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3.5 rounded-xl font-bold text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 shadow-xs active:scale-[0.98] transition-all text-center text-sm sm:text-base"
              >
                <PhoneIcon className="w-4 h-4 sm:w-5 sm:h-5 text-yellow-600 shrink-0" />
                <span dir="ltr">{PHONE_DISPLAY}</span>
              </a>
            </div>
          </div>

          <div className="hidden lg:block lg:col-span-5">
            <div className="relative mx-auto w-full max-w-md">
              <div className="relative overflow-hidden rounded-3xl bg-slate-200 shadow-xl shadow-slate-900/10 border-4 border-white ring-1 ring-slate-200/80">
                {heroImg('w-full h-auto max-h-[34rem] object-cover object-top')}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function FaqList({ faq }) {
  const { t } = useTreatmentText();
  if (!faq?.length) return null;
  return (
    <section id="faq" className="scroll-mt-36 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6 md:p-8 shadow-xs">
      <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-4">{t.faq}</h2>
      <div className="divide-y divide-slate-200">
        {faq.map((item, index) => (
          <details key={`faq-${index}`} className="group py-4" open={index === 0}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-start text-base sm:text-lg font-bold text-slate-900">
              <h3>{item.question}</h3>
              <span className="mt-1 shrink-0 text-slate-400 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
            </summary>
            <p className="mt-3 text-sm sm:text-base leading-relaxed sm:leading-loose text-slate-600">{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/**
 * Article body: sections in reading order in one column, with an "on this page"
 * list and a call card beside it on wide screens.
 */
export function TreatmentBody({ sections = [], tables = [], faq = [] }) {
  const { lang, t } = useTreatmentText();
  const toc = [
    ...sections.map((section, index) => ({ id: section.id || `section-${index}`, title: section.title })),
    ...(faq.length ? [{ id: 'faq', title: t.faq }] : []),
  ];

  return (
    <section className="py-8 sm:py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 lg:grid lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-8 flex flex-col gap-4 sm:gap-6">
          {sections.map((section, index) => {
            const id = section.id || `section-${index}`;
            return (
              <div key={id} id={id} className="scroll-mt-36">
                <ContentSection id={id} title={section.title} text={section.content} highlights={section.bold} />
              </div>
            );
          })}

          {tables.map((table, index) => (
            <DataTable key={`${table.title || 'table'}-${index}`} table={table} />
          ))}

          <FaqList faq={faq} />
        </div>

        <aside className="hidden lg:block lg:col-span-4">
          <div className="sticky top-36 flex flex-col gap-4">
            {toc.length >= 3 ? (
              <nav aria-label={t.toc} className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                <p className="mb-3 text-sm font-black text-slate-950">{t.toc}</p>
                <ol className="flex flex-col gap-2 text-sm">
                  {toc.map((item) => (
                    <li key={item.id}>
                      <a href={`#${item.id}`} className="text-slate-600 hover:text-slate-950 hover:underline">{item.title}</a>
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}
            <div className="rounded-2xl bg-slate-950 p-5 text-white shadow-md">
              <p className="font-bold">{t.ctaTitle}</p>
              <a href={`tel:${PHONE_TEL}`} className="mt-3 inline-flex items-center gap-2 font-black text-yellow-300 hover:text-yellow-200">
                <PhoneIcon className="w-4 h-4" />
                <span dir="ltr">{PHONE_DISPLAY}</span>
              </a>
              <a href={`/${lang}/contact-us`} className="mt-2 block text-sm text-slate-300 hover:text-white hover:underline">{t.ctaContact}</a>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

/** Links to the other treatments in the header menu (internal links help search engines find every page). */
export function RelatedTreatments() {
  const { lang, t } = useTreatmentText();
  const pathname = usePathname() || '';
  const items = (header.navbar?.[lang]?.dropdown?.items || []).filter((item) => !pathname.endsWith(item.link));
  if (!items.length) return null;

  return (
    <section className="py-8 sm:py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-4 sm:mb-6">{t.related}</h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {items.map((item) => (
            <li key={item.link}>
              <a
                href={`/${lang}/${item.link}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 font-bold text-slate-800 shadow-xs hover:border-slate-300 hover:shadow-md transition-all"
              >
                <span>{item.text}</span>
                <span className="text-slate-400 rtl:rotate-180" aria-hidden="true">→</span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function TreatmentCta() {
  const { lang, t } = useTreatmentText();
  return (
    <section className="pb-12 sm:pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl bg-slate-950 px-6 py-8 sm:px-10 sm:py-10 text-white shadow-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-black">{t.ctaTitle}</h2>
            <p className="mt-3 text-slate-300 leading-relaxed">{t.ctaText}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 shrink-0">
            <a
              href={`tel:${PHONE_TEL}`}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3.5 rounded-xl font-bold text-slate-950 bg-yellow-300 hover:bg-yellow-200 transition-colors"
            >
              <PhoneIcon className="w-5 h-5" />
              <span dir="ltr">{PHONE_DISPLAY}</span>
            </a>
            <a
              href={`/${lang}/contact-us`}
              className="inline-flex items-center justify-center min-h-[48px] px-6 py-3.5 rounded-xl font-bold text-white border border-white/30 hover:bg-white/10 transition-colors"
            >
              {t.ctaContact}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
