// LanguageContext.js
import React, { createContext, useState, useContext, useEffect } from 'react';
import { usePathname } from 'expo-router';

import { getLanguageFromPath, getLanguageFromSubdomain } from '../utils';

const LanguageContext = createContext();

const DEFAULT_LANG = 'fa';

function readStoredLang() {
    try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem('lang') : null;
    } catch {
        return null;
    }
}

/**
 * The language comes from the route (/fa, /en, /ru) so that the static export
 * renders each page in its own language. Browser-only sources (subdomain,
 * localStorage) are read after mount and only for paths without a language.
 */
export const LanguageProvider = ({ children }) => {
    const pathLang = getLanguageFromPath(usePathname());
    const [browserLang, setBrowserLang] = useState(null);

    useEffect(() => {
        if (pathLang) return;
        setBrowserLang(getLanguageFromSubdomain() || readStoredLang());
    }, [pathLang]);

    const lang = pathLang || browserLang || DEFAULT_LANG;

    const changeLang = (nextLang) => {
        setBrowserLang(nextLang);
        try {
            localStorage.setItem('lang', nextLang);
        } catch {
            // Storage can be unavailable (private mode); the URL still carries the language.
        }
    };

    return (
        <LanguageContext.Provider value={{ lang, changeLang }}>
            {children}
        </LanguageContext.Provider>
    );
};

export const useLanguage = () => useContext(LanguageContext);
