import React, { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import {
  identifyFullScreenUrl,
  identifyIframeUrl,
  identifySpeciesFromHash,
} from '../lib/identifyBridge';

export default function IdentifyView() {
  const { lang } = useLanguage();
  const [species, setSpecies] = useState<string | null>(() =>
    typeof window !== 'undefined' ? identifySpeciesFromHash(window.location.hash) : null,
  );

  useEffect(() => {
    const sync = () => setSpecies(identifySpeciesFromHash(window.location.hash));
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const clearSpecies = () => {
    setSpecies(null);
    if (typeof window !== 'undefined' && window.location.hash !== '#identify') {
      window.history.replaceState(null, '', '#identify');
    }
  };

  const title = lang === 'EN' ? 'What to identify next' : 'Quoi identifier ensuite';

  return (
    <div className="max-w-6xl mx-auto -my-4 sm:my-0 space-y-3 animate-fadeIn">
      <section className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display font-semibold text-xl sm:text-2xl text-wood-950 tracking-tight">{title}</h1>
        {species && (
          <button
            type="button"
            onClick={clearSpecies}
            aria-label={lang === 'EN' ? `Show all species (clear ${species})` : `Afficher toutes les espèces (retirer ${species})`}
            title={lang === 'EN' ? 'Show all species' : 'Afficher toutes les espèces'}
            className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-8 px-3 rounded-full border border-sage-200 bg-sage-50 text-xs sm:text-sm font-medium text-sage-800 hover:border-sage-500 hover:bg-sage-100 transition-colors cursor-pointer"
          >
            <em className="italic">{species}</em>
            <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </button>
        )}
        <a
          href={identifyFullScreenUrl(lang, species)}
          target="_blank"
          rel="noopener"
          className="ml-auto inline-flex items-center gap-1.5 min-h-11 sm:min-h-9 px-3.5 rounded-full border border-sage-200 bg-white text-sm font-semibold text-sage-700 hover:border-sage-500 hover:bg-sage-50 hover:text-sage-950 transition-colors"
        >
          {lang === 'EN' ? 'Open full screen' : 'Plein écran'}
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
        </a>
      </section>

      {/* dvh so the phone's browser bar doesn't push the frame's bottom off screen */}
      <iframe
        key={species ?? ''}
        src={identifyIframeUrl(lang, species)}
        title={species ? `${title}: ${species}` : title}
        className="block w-full h-[calc(100dvh-11rem)] min-h-[480px] rounded-3xl border border-sage-100 bg-white shadow-md shadow-gray-300"
        allow="clipboard-write"
      />
    </div>
  );
}
