import React from 'react';
import { ExternalLink } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

const IDENTIFY_URL = 'https://id.openbiodiversity.ca/';

export default function IdentifyView() {
  const { lang } = useLanguage();
  const title = lang === 'EN' ? 'What to identify next' : 'Quoi identifier ensuite';

  const langParam = lang.toLowerCase();

  return (
    <div className="max-w-6xl mx-auto -my-4 sm:my-0 space-y-3 animate-fadeIn">
      <section className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display font-semibold text-xl sm:text-2xl text-wood-950 tracking-tight">{title}</h1>
        <a
          href={`${IDENTIFY_URL}?lang=${langParam}`}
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
        src={`${IDENTIFY_URL}?embed=1&theme=light&lang=${langParam}`}
        title={title}
        className="block w-full h-[calc(100dvh-11rem)] min-h-[480px] rounded-3xl border border-sage-100 bg-white shadow-md shadow-gray-300"
        allow="clipboard-write"
      />
    </div>
  );
}
