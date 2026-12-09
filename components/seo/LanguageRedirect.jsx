import React from 'react';
import { Redirect } from 'expo-router';
import Head from 'expo-router/head';

const siteUrl = 'https://dr-khatayee.com';

/**
 * Redirect for URLs without a language (/, /about-us, ...). The static HTML
 * carries a canonical link and an instant meta refresh, which search engines
 * treat as a permanent redirect; the client-side Redirect handles the app.
 */
export default function LanguageRedirect({ href }) {
  const lang = href.split('/')[1] || 'fa';
  return (
    <>
      <Head>
        <html lang={lang} dir={lang === 'fa' ? 'rtl' : 'ltr'} />
        <link rel="canonical" href={`${siteUrl}${href}`} />
        <meta httpEquiv="refresh" content={`0; url=${href}`} />
      </Head>
      <Redirect href={href} />
    </>
  );
}
