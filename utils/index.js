export const knownLanguages = ['en', 'fa', 'ru'];

/** Language from the first path segment (/fa/..., /en/...). Safe during static rendering. */
export function getLanguageFromPath(pathname = '') {
    const langInUrl = (pathname || '').split('/')[1] || '';
    return knownLanguages.includes(langInUrl) ? langInUrl : null;
}

/** Language from a subdomain such as en.dr-khatayee.com. Browser only. */
export function getLanguageFromSubdomain() {
    if (typeof window === 'undefined') return null;
    const subdomain = window.location.hostname.split('.')[0];
    return knownLanguages.includes(subdomain) ? subdomain : null;
}

/** Path language wins over subdomain language; defaults to fa. */
export function getLanguageFromUrl() {
    if (typeof window === 'undefined') return 'fa';
    return getLanguageFromPath(window.location.pathname) || getLanguageFromSubdomain() || 'fa';
}

export function getQueryParam(key) {
    if (typeof window === 'undefined') return null;
    const search = window.location.search;
    const params = new URLSearchParams(search);
    return params.get(key);
  }
  
  export function isTruthy(value) {
    return value === 1 || value === 'true' || value === '1'
  }
  