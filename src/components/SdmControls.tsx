import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Category } from '../data/sdmCategories';
import { Span } from '../data/sdmTemporal';
import Timeline from './SdmTimeline';
import type { View } from './SdmMap';

type L = [string, string]; // EN, FR
// The prototype Change view is unlisted: its button shows only when the page was opened from a view=categories link
// Definition, action, and the matching term in the literature for each zone
export const CAT_TIPS: Record<Category, L> = {
  confirmed: ['Suitable now and in 2100, inside the known range, observed within 40 km. Protect. Stable documented range.', "Favorable aujourd'hui et en 2100, dans l'aire connue, observé à moins de 40 km. À protéger. Aire documentée stable."],
  'in-range': ['Suitable now and in 2100, inside the known range, no observation within 40 km. Look here. Suitable, unrecorded.', "Favorable aujourd'hui et en 2100, dans l'aire connue, sans observation à moins de 40 km. À explorer. Favorable, non observé."],
  'range-gap': ['Horizon with records: suitable and observed outside the known range. The range map may need redrawing. Recorded outside range.', "Horizon avec mentions : favorable et observé hors de l'aire connue. La carte de l'aire est peut-être à revoir. Observé hors de l'aire."],
  frontier: ['Suitable now and in 2100, outside the known range, no observation within 40 km. Survey here. Suitable outside range.', "Favorable aujourd'hui et en 2100, hors de l'aire connue, sans observation à moins de 40 km. À inventorier. Favorable hors de l'aire."],
  'climate-risk': ['Suitable now, not in 2100. Watch. Projected loss of suitable climate.', "Favorable aujourd'hui, pas en 2100. À surveiller. Perte projetée de climat favorable."],
  'climate-risk-recorded': ['Losing ground with records: suitable now, not in 2100, observed within 40 km. Act first. Documented populations at risk.', "En recul avec mentions : favorable aujourd'hui, pas en 2100, observé à moins de 40 km. Agir d'abord. Populations documentées à risque."],
  'newly-suitable': ['Not suitable now, suitable in 2100. Prepare. Projected gain of suitable climate.', "Non favorable aujourd'hui, favorable en 2100. À préparer. Gain projeté de climat favorable."],
  'newly-suitable-recorded': ['Arrival zone with records: not suitable now, suitable in 2100, observed within 40 km. Likely first arrivals. Track here.', "Terre d'accueil avec mentions : non favorable aujourd'hui, favorable en 2100, observé à moins de 40 km. Arrivées probables. À suivre."],
};

interface Props {
  slug?: string; lang: string; left: string; slot: HTMLElement | null; view: View; onViewChange: (v: View) => void;
  showOcc: boolean; onToggleOcc: () => void; occBusy: boolean; occErr: boolean;
  showObs: boolean; span: Span; onSpanChange: (s: Span) => void; extra?: React.ReactNode;
  // Whether the species has SDM zone files; null while that is being checked
  zonesOk?: boolean | null;
}

export default function SdmControls({ zonesOk, slug, lang, left, slot, view, onViewChange, showOcc, onToggleOcc, occBusy, occErr, showObs, span, onSpanChange, extra }: Props) {
  // Read once per mount: the explorer remounts when a new link is opened, and switching views must not hide the button
  const [PROTO] = useState(() => window.location.hash.includes('view=categories'));
  const i = lang === 'EN' ? 0 : 1, t = (a: string, b: string) => (i ? b : a);
  // Each control gets a title tooltip and a screen-reader description
  const tips: [string, string][] = [];
  const tip = (id: string, text: string) => { tips.push([id, text]); return { title: text, 'aria-describedby': `sdm-tip-${id}` }; };
  const seg = (on: boolean) => `px-3 py-1.5 min-h-11 sm:min-h-0 whitespace-nowrap cursor-pointer ${on ? 'bg-sage-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`;
  const cats = view === 'categories';
  const views = [
    { k: 'current', on: view === 'suitability', label: t('Current (1981-2010)', 'Actuel (1981-2010)'), tip: t('Where conditions are suitable today, from 1981-2010 climate', "Où les conditions sont favorables aujourd'hui, selon le climat 1981-2010"), go: () => onViewChange('suitability') },
    // The connectivity map is a checkbox within Future (view 'connectivity'), so the tab stays pressed and keeps it when re-clicked
    { k: 'future', on: view === 'future' || view === 'connectivity', label: t('Future (2071–2100)', 'Futur (2071–2100)'), tip: t("Predicted suitability for 2071–2100 under SSP3-7.0, kept to areas near the species' records and range", "Convenance prédite pour 2071–2100 selon le SSP3-7.0, limitée aux zones proches des mentions et de l'aire de l'espèce"), go: () => { if (view !== 'connectivity') onViewChange('future'); } },
    { k: 'uncertainty', on: view === 'uncertainty', label: t('Uncertainty', 'Incertitude'), tip: t('How many of the 4 models agree the species is present (1981-2010), current period only', 'Nombre de modèles sur 4 qui prédisent la présence de l\'espèce (1981-2010), période actuelle seulement'), go: () => onViewChange('uncertainty') },
    // Written SDM with "zones" as a subscript; off for species whose zone files are not out yet
    { k: 'zones', on: view === 'zones', label: 'SDM zones', node: <>SDM<sub className="text-[0.75em]">zones</sub></>, off: zonesOk === false && view !== 'zones',
      tip: zonesOk === false ? t('No SDM zones for this species yet', 'Pas encore de zones MDE pour cette espèce') : t('Where the species is confirmed, expected or could extend its range today, from the ensemble model cut at a suitability threshold; tick Future zones to add the changes by 2071-2100', "Où l'espèce est confirmée, attendue ou pourrait étendre son aire aujourd'hui, selon le modèle d'ensemble coupé à un seuil de convenance; cochez Zones futures pour ajouter les changements d'ici 2071-2100"),
      go: () => onViewChange('zones') },
  ] as { k: string; on: boolean; label: string; tip: string; go: () => void; node?: React.ReactNode; off?: boolean }[];
  // A phone cannot fit every view, so the group scrolls sideways; fade its right edge while more views lie past it
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const fits = () => { const r = row.current; if (r) setMore(r.scrollLeft + r.clientWidth < r.scrollWidth - 1); };
  useEffect(() => {
    fits();
    const ro = new ResizeObserver(fits);
    if (row.current) ro.observe(row.current);
    return () => ro.disconnect();
  }, [lang]);
  return (
    <div className={`absolute top-3 ${left} right-16 @[600px]:right-[18.5rem] flex flex-wrap items-start gap-2 text-xs font-sans z-10 transition-all duration-300 pointer-events-none [&>*]:pointer-events-auto`}>
      <div id="sdm-view-buttons" ref={row} onScroll={fits} role="group" aria-label={t('Map view', 'Vue de la carte')} className={`flex max-w-full rounded-lg overflow-x-auto shadow-sm border border-gray-200 ${more ? 'mask-r-from-[calc(100%-2.5rem)]' : ''}`}>
        {views.map((v) => <button key={v.k} onClick={v.go} aria-pressed={v.on} disabled={v.off} {...tip(`v${v.k}`, v.tip)} className={`${seg(v.on)} ${v.off ? 'opacity-50 !cursor-not-allowed' : ''}`}>{v.node ?? v.label.replace(/(\d)-(\d)/g, '$1\u2011$2') /* non-breaking hyphen: on a phone the years wrap as one unit */}</button>)}
        {PROTO && <button onClick={() => onViewChange('categories')} aria-pressed={cats} {...tip('vcat', t('Compares today with 2100 (SSP3-7.0) and sorts every place into zones', "Compare aujourd'hui et 2100 (SSP3-7.0) et classe chaque lieu en zones"))} className={seg(cats)}>
          {t('Zones, current to future', 'Zones, actuel à futur')} <span className="ml-1 text-xs uppercase opacity-70">{t('prototype', 'prototype')}</span>
        </button>}
      </div>
      {/* The layers live in the right-hand column that SdmMap owns */}
      {slot && createPortal(<fieldset className="min-w-0 text-gray-700 flex flex-col gap-1.5">
        <legend className="sr-only">{t('Dots on the map', 'Points sur la carte')}</legend>
        {/* The zones depend on the baseline years, so the slider stays when the dots are hidden */}
        {(showObs || cats) && <Timeline from={span[0]} to={span[1]} onChange={onSpanChange} lang={lang} />}
        {/* A different set from the dated observations above: fixed, undated, and not moved by the slider */}
        {checkbox(onToggleOcc, showOcc, t('GBIF records for the model', 'Mentions GBIF pour le modèle'), tip('train', t('The GBIF records gathered for the model, used or not; colour them by use, year, record type, source or precision', 'Les mentions GBIF rassemblées pour le modèle, utilisées ou non; colorez-les selon leur usage, leur année, leur type, leur source ou leur précision')), occBusy)}
        {showOcc && occErr && <p role="alert" className="text-xs text-red-700">{t('Could not load GBIF records. Try again later.', 'Impossible de charger les observations GBIF. Réessayez plus tard.')}</p>}
        {extra}
      </fieldset>, slot)}
      {tips.map(([id, text]) => <span key={id} id={`sdm-tip-${id}`} className="sr-only">{text}</span>)}
    </div>
  );
}

export const checkbox = (onChange: () => void, checked: boolean, label: string, props: object, busy = false) => (
  <label className={`flex min-h-6 items-center gap-1.5 cursor-pointer ${busy ? 'animate-pulse' : ''}`} {...props}>
    <input type="checkbox" className="accent-sage-500" checked={checked} onChange={onChange} aria-busy={busy} />
    {label}
  </label>
);
