import React from 'react';
import { useLanguage } from '../../../../hooks';
import Seo from '../../../../components/seo/Seo';
import SoloImageContentImageLines from '../../../../components/pageTemplates/SoloImageContentImageLines';
import * as text from './gum-treatment.json';

// Persian only for now: other languages show the Persian page, and its canonical
// points at /fa/ so search engines index one version.
export default function GumTreatment() {
  const { lang = 'fa' } = useLanguage() || {};
  const contentLang = text[lang] ? lang : 'fa';
  const content = text[contentLang];

  return (
    <div dir={contentLang === 'fa' ? 'rtl' : 'ltr'} lang={contentLang}>
      <Seo
        lang={lang}
        path="/treatments/gum-treatment"
        title={content.seoTitle}
        description={content.seoDescription}
        image={content.heroImage}
        faq={content.faq}
        languages={['fa']}
      />
      <SoloImageContentImageLines
        title={content.title}
        intro={content.intro}
        heroImage={content.heroImage}
        heroAlt={content.heroAlt}
        sections={content.sections}
        faq={content.faq}
        images={content.images}
      />
    </div>
  );
}
