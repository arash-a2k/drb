import React from 'react';
import { useLanguage } from '../../../../hooks';
import LanguageRedirect from '../../../../components/seo/LanguageRedirect';

// Merged into /treatments/composite-veneer (one page per topic avoids the two
// pages competing for the same searches).
export default function CompositeVeneersRedirect() {
  const { lang = 'fa' } = useLanguage() || {};
  return <LanguageRedirect href={`/${lang}/treatments/composite-veneer`} />;
}
