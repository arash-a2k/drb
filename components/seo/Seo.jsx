import React from 'react';
import Head from 'expo-router/head';

const siteUrl = 'https://dr-khatayee.com';

const clinicSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'MedicalClinic',
      '@id': `${siteUrl}/#clinic`,
      name: 'Dentistry Clinic Dr. Babak Khatayee',
      alternateName: 'مطب دکتر بابک ختایی',
      url: siteUrl,
      logo: `${siteUrl}/assets/images/logo.png`,
      image: `${siteUrl}/assets/images/carousel/office-main.webp`,
      telephone: ['+982122728768', '+982126851277', '+989039409045'],
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'No. 14, Moghadas Ardebili Street, Zafaraniyeh',
        addressLocality: 'Tehran',
        addressCountry: 'IR',
      },
      medicalSpecialty: ['Dentistry', 'CosmeticDentistry', 'DentalImplant'],
      founder: {
        '@id': `${siteUrl}/#dr-babak-khatayee`,
      },
    },
    {
      '@type': 'Person',
      '@id': `${siteUrl}/#dr-babak-khatayee`,
      name: 'Dr. Babak Khatayee',
      alternateName: 'دکتر بابک ختایی',
      jobTitle: 'Dentist',
      worksFor: {
        '@id': `${siteUrl}/#clinic`,
      },
      identifier: {
        '@type': 'PropertyValue',
        propertyID: 'Iran Medical Council Number',
        value: '133476',
      },
    },
  ],
};

export const siteLanguages = ['fa', 'en', 'ru'];

// GitHub Pages serves language home pages as folders: /fa/ (200), /fa (301).
// Other pages are files: /fa/about-us (200), /fa/about-us/ (404).
export const pageUrl = (lang, path = '') => `${siteUrl}/${lang}${path || '/'}`;
const ogLocales = { fa: 'fa_IR', en: 'en_US', ru: 'ru_RU' };

/**
 * Page <head> tags. Uses expo-router/head so the tags are written into the
 * static HTML at export time, which is what search engines read.
 */
export default function Seo({
  lang = 'fa',
  title,
  description,
  path = '',
  image = '/assets/images/carousel/office-main.webp',
  // Languages this page has real content in. A language missing here falls back
  // to English content (or, for a Persian-only page, to Persian), so its
  // canonical points at that page.
  languages = siteLanguages,
  faq = [],
}) {
  const contentLang = languages.includes(lang) ? lang : (languages.includes('en') ? 'en' : languages[0]);
  const canonical = pageUrl(contentLang, path);
  const dir = contentLang === 'fa' ? 'rtl' : 'ltr';
  const faqSchema = faq && faq.length > 0 ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })),
  } : null;

  return (
    <Head>
      <html lang={contentLang} dir={dir} />
      {title && <title>{title}</title>}
      {description && <meta name="description" content={description} />}
      <link rel="canonical" href={canonical} />
      {languages.map((code) => (
        <link key={code} rel="alternate" hrefLang={code} href={pageUrl(code, path)} />
      ))}
      <link rel="alternate" hrefLang="x-default" href={pageUrl('fa', path)} />
      <meta property="og:type" content="website" />
      <meta property="og:locale" content={ogLocales[contentLang] || ogLocales.fa} />
      {title && <meta property="og:title" content={title} />}
      {description && <meta property="og:description" content={description} />}
      <meta property="og:url" content={canonical} />
      <meta property="og:image" content={`${siteUrl}${image}`} />
      <script type="application/ld+json">{JSON.stringify(clinicSchema)}</script>
      {faqSchema && <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>}
    </Head>
  );
}
