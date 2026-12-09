import React from 'react';

const responsiveBackground = `
body {
  background-color: #fff;
}
@media (prefers-color-scheme: dark) {
  body {
    background-color: #fff;
  }
}`;

export default function Root({ children }) {

  // lang and dir are set per page by components/seo (Seo, LanguageRedirect).
  // Expo's static renderer adds them after "<html ", so the tag needs one attribute.
  return (
    <html prefix="og: https://ogp.me/ns#">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />


        {/* Using raw CSS styles as an escape-hatch to ensure the background color never flickers in dark-mode. */}
        <style dangerouslySetInnerHTML={{ __html: responsiveBackground }} />
        {/* Add any additional <head> elements that you want globally available on web... */}
        {process.env.EXPO_PUBLIC_PREVIEW === '1' && (
          <meta name="robots" content="noindex,nofollow" />
        )}
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}

