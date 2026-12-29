import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Info, Maximize2, Minimize2, X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import {
  buildSdmExplorerHash,
  identifyFullScreenUrl,
  identifyIframeUrl,
  identifySpeciesFromHash,
  isTrustedIdentifyOrigin,
  parseIdentifyMessage,
  shouldClearSpeciesChip,
} from '../lib/identifyBridge';

export default function IdentifyView() {
  const { lang } = useLanguage();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const initialSpecies = typeof window !== 'undefined' ? identifySpeciesFromHash(window.location.hash) : null;
  const [species, setSpecies] = useState<string | null>(initialSpecies);
  const [iframeSpecies, setIframeSpecies] = useState<string | null>(initialSpecies);
  const [liveHash, setLiveHash] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const sync = () => {
      const next = identifySpeciesFromHash(window.location.hash);
      setSpecies(next);
      setIframeSpecies(next);
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    setLiveHash(null);
  }, [iframeSpecies, lang]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      if (!isTrustedIdentifyOrigin(event.origin, window.location.hostname)) return;
      const msg = parseIdentifyMessage(event.data);
      if (!msg) return;
      if (msg.type === 'wtid:state') {
        setLiveHash(msg.hash || null);
        if (shouldClearSpeciesChip(species, msg.hash)) {
          setSpecies(null);
          if (window.location.hash !== '#identify') {
            window.history.replaceState(null, '', '#identify');
          }
        }
      } else if (msg.type === 'wtid:open-sdm') {
        window.location.hash = buildSdmExplorerHash(msg, lang);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [lang, species]);

  const clearSpecies = () => {
    setSpecies(null);
    setIframeSpecies(null);
    setLiveHash(null);
    if (typeof window !== 'undefined' && window.location.hash !== '#identify') {
      window.history.replaceState(null, '', '#identify');
    }
  };

  const title = lang === 'EN' ? 'What to identify next' : 'Quoi identifier ensuite';
  const expandLabel = expanded
    ? lang === 'EN' ? 'Exit full screen' : 'Quitter le plein écran'
    : lang === 'EN' ? 'Expand' : 'Agrandir';
  const openToolTitle =
    lang === 'EN'
      ? 'Open standalone tool at id.openbiodiversity.ca'
      : "Ouvrir l'outil complet sur id.openbiodiversity.ca";

  return (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-50 flex flex-col bg-white'
          : 'w-full flex flex-col overflow-hidden rounded-2xl border border-sage-200/80 bg-white shadow-xs h-[calc(100dvh-6.75rem)] min-h-[520px] animate-fadeIn'
      }
    >
      <h1 className="sr-only">{title}</h1>

      <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5 px-3 py-1.5 bg-wood-50/70 border-b border-sage-200/70 text-xs">
        <details className="group">
          <summary className="list-none inline-flex items-center gap-1.5 min-h-7 px-1.5 -ml-1.5 rounded-md text-wood-700 hover:text-wood-950 hover:bg-sage-100/70 font-medium cursor-pointer select-none">
            <Info className="w-3.5 h-3.5 text-sage-700 shrink-0" aria-hidden="true" />
            <span>{lang === 'EN' ? 'About Identify' : "À propos d'Identifier"}</span>
          </summary>
          <p className="mt-1.5 mb-1 max-w-3xl text-xs leading-relaxed text-wood-600">
            {lang === 'EN'
              ? 'Prioritises Canada-wide iNaturalist observations that still need an identification across Easy confirms, Might be wrong, Narrow it down, and All needing ID. Open any card to compare look-alikes, range maps, and seasonality, or sign in with iNaturalist to post IDs directly.'
              : "Hiérarchise les observations iNaturalist au Canada qui attendent encore une identification (Confirmations faciles, Peut-être erronées, À préciser, Toutes à identifier). Ouvrez une carte pour comparer les espèces semblables, les aires et la saisonnalité, ou connectez-vous à iNaturalist pour identifier directement."}
          </p>
        </details>

        {species && (
          <button
            type="button"
            onClick={clearSpecies}
            aria-label={lang === 'EN' ? `Show all species (clear ${species})` : `Afficher toutes les espèces (retirer ${species})`}
            title={lang === 'EN' ? 'Show all species' : 'Afficher toutes les espèces'}
            className="inline-flex items-center gap-1.5 min-h-7 px-2.5 rounded-full border border-sage-200 bg-sage-50 font-medium text-sage-800 hover:border-sage-500 hover:bg-sage-100 transition-colors cursor-pointer"
          >
            <em className="italic">{species}</em>
            <X className="w-3 h-3 shrink-0" aria-hidden="true" />
          </button>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-pressed={expanded}
            aria-label={expandLabel}
            title={expanded ? (lang === 'EN' ? 'Exit full screen (Esc)' : 'Quitter le plein écran (Échap)') : expandLabel}
            className="inline-flex items-center gap-1 min-h-7 px-2 rounded-md text-wood-700 hover:text-wood-950 hover:bg-sage-100/70 font-medium transition-colors cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}
            <span className="hidden sm:inline">{expandLabel}</span>
          </button>
          <a
            href={identifyFullScreenUrl(lang, species, liveHash)}
            target="_blank"
            rel="noopener"
            title={openToolTitle}
            aria-label={openToolTitle}
            className="inline-flex items-center gap-1 min-h-7 px-2 rounded-md text-sage-700 hover:text-sage-950 hover:bg-sage-100/70 font-semibold transition-colors"
          >
            <span>id.openbiodiversity.ca</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      <iframe
        ref={iframeRef}
        key={iframeSpecies ?? ''}
        src={identifyIframeUrl(lang, iframeSpecies)}
        title={species ? `${title}: ${species}` : title}
        className="block flex-1 w-full min-h-0 border-0 bg-white"
        allow="clipboard-write"
      />
    </div>
  );
}
