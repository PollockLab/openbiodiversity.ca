import React from 'react';
import { ExternalLink, Info } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

const IDENTIFY_URL = 'https://id.openbiodiversity.ca/';

export default function IdentifyView() {
  const { lang } = useLanguage();
  const title = lang === 'EN' ? 'What to identify next' : 'Quoi identifier ensuite';

  return (
    <div className="max-w-6xl mx-auto -my-4 sm:my-0 space-y-3 animate-fadeIn">
      <section className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display font-semibold text-xl sm:text-2xl text-wood-950 tracking-tight">{title}</h1>
        {/* details, not a hover tooltip: it opens on touch and with the keyboard */}
        <details className="group">
          <summary className="inline-flex items-center gap-1 rounded-full bg-sage-100 px-2.5 py-1 text-xs font-semibold text-sage-950 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            {lang === 'EN' ? 'BC pilot' : 'Pilote C.-B.'}
            <Info className="w-3.5 h-3.5" aria-hidden="true" />
          </summary>
          <p className="absolute inset-x-0 top-full z-10 mt-2 sm:right-auto sm:w-80 rounded-2xl bg-white p-3 text-xs leading-relaxed text-gray-600 shadow-md shadow-gray-300">
            {lang === 'EN'
              ? 'iNaturalist records in British Columbia that still need an ID, ranked for Blitz the Gap. The same tool can run for any province.'
              : "Observations iNaturalist de la Colombie-Britannique qui attendent une identification, classées pour Blitz the Gap. Le même outil peut servir dans toute province."}
          </p>
        </details>
        <a
          href={IDENTIFY_URL}
          target="_blank"
          rel="noopener"
          className="ml-auto inline-flex items-center gap-1.5 text-sm font-semibold text-sage-700 hover:text-sage-950"
        >
          {lang === 'EN' ? 'Open full screen' : 'Plein écran'}
          <ExternalLink className="w-4 h-4" aria-hidden="true" />
        </a>
      </section>

      {/* dvh so the phone's browser bar doesn't push the frame's bottom off screen */}
      <iframe
        src={`${IDENTIFY_URL}?embed=1&theme=light&lang=${lang.toLowerCase()}`}
        title={title}
        className="block w-full h-[calc(100dvh-11rem)] min-h-[480px] rounded-3xl border border-sage-100 bg-white shadow-md shadow-gray-300"
        allow="clipboard-write"
      />
    </div>
  );
}
