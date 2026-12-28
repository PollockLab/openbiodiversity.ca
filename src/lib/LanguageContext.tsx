import React, { createContext, useContext, useState, ReactNode } from 'react';

export type Language = 'EN' | 'FR';

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function clearLangParam(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('lang');
  if (url.hash.includes('?')) {
    const [tab, rawQuery] = url.hash.split('?', 2);
    const hashParams = new URLSearchParams(rawQuery);
    hashParams.delete('lang');
    const rest = hashParams.toString();
    url.hash = rest ? `${tab}?${rest}` : tab;
  }
  return url.toString();
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>(() => {
    if (typeof window !== 'undefined') {
      // A lang in the link (#tab?lang=fr or ?lang=fr) wins over the saved choice for this visit
      const hashQuery = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      const linked = (hashQuery.get('lang') ?? new URLSearchParams(window.location.search).get('lang'))?.toUpperCase();
      if (linked === 'FR' || linked === 'EN') return linked;
      const saved = localStorage.getItem('openbiodiversity_lang');
      if (saved === 'FR' || saved === 'EN') return saved;
      // First visit: follow the browser, so French-speaking visitors don't land in English
      if (navigator.language?.toLowerCase().startsWith('fr')) return 'FR';
    }
    return 'EN';
  });

  const handleSetLang = (newLang: Language) => {
    setLang(newLang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('openbiodiversity_lang', newLang);
      const cleaned = clearLangParam(window.location.href);
      if (cleaned !== window.location.href) {
        window.history.replaceState(null, '', cleaned);
      }
    }
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang: handleSetLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
}
