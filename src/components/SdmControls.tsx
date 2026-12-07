import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Category } from '../data/sdmCategories';
import { Span } from '../data/sdmTemporal';
import { CLASS, sdmMetadataUrl } from '../data/sdmSource';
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

// The clip settings the pipeline wrote for this species; every field is optional because the file is external
type Clip = { method?: string; D_km?: number; half_km?: number; zero_km?: number };

interface Props {
  slug?: string; lang: string; left: string; slot: HTMLElement | null; view: View; onViewChange: (v: View) => void;
  showOcc: boolean; onToggleOcc: () => void; occBusy: boolean; occErr: boolean;
  showObs: boolean; onToggleObs: () => void; span: Span; onSpanChange: (s: Span) => void; onMethod: () => void; extra?: React.ReactNode;
}

export default function SdmControls({ slug, lang, left, slot, view, onViewChange, showOcc, onToggleOcc, occBusy, occErr, showObs, onToggleObs, span, onSpanChange, onMethod, extra }: Props) {
  // Read once per mount: the explorer remounts when a new link is opened, and switching views must not hide the button
  const [PROTO] = useState(() => window.location.hash.includes('view=categories'));
  const i = lang === 'EN' ? 0 : 1, t = (a: string, b: string) => (i ? b : a);
  const [clip, setClip] = useState<{ slug: string; clip: Clip } | null>(null);
  useEffect(() => {
    if (!slug) return;
    const ctl = new AbortController();
    fetch(sdmMetadataUrl(slug), { signal: ctl.signal }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((m) => setClip({ slug, clip: m.clip ?? {} })).catch(() => {}); // no metadata: the help text keeps its general sentence
    return () => ctl.abort();
  }, [slug]);
  const c = clip?.slug === slug ? clip.clip : null;
  const km = (v?: number) => (typeof v === 'number' ? `${v.toLocaleString(i ? 'fr' : 'en')} km` : null);
  // Quoted from the metadata in the pipeline's own terms, so the text cannot disagree with how the map was made
  // The pipeline's method (hull of records + range polygon, buffer D, half-normal taper) said in reader words
  const settings = c?.method && km(c.D_km) && km(c.half_km) && km(c.zero_km) ? t(`For this species, the map keeps full values up to ${km(c.D_km)} from the records and the range, then fades them: half strength at ${km(c.half_km)}, nothing past ${km(c.zero_km)}.`, `Pour cette espèce, la carte garde les valeurs complètes jusqu'à ${km(c.D_km)} des mentions et de l'aire, puis les atténue : moitié à ${km(c.half_km)}, rien au-delà de ${km(c.zero_km)}.`) : null;
  // Each control gets a title tooltip and a screen-reader description
  const tips: [string, string][] = [];
  const tip = (id: string, text: string) => { tips.push([id, text]); return { title: text, 'aria-describedby': `sdm-tip-${id}` }; };
  const seg = (on: boolean) => `px-3 py-1.5 cursor-pointer ${on ? 'bg-sage-500 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`;
  const cats = view === 'categories';
  const views = [
    { k: 'current', on: view === 'suitability', label: t('Current (1981-2010)', 'Actuel (1981-2010)'), tip: t('Where conditions are suitable today, from 1981-2010 climate', "Où les conditions sont favorables aujourd'hui, selon le climat 1981-2010"), go: () => onViewChange('suitability') },
    { k: 'uncertainty', on: view === 'uncertainty', label: t('Uncertainty', 'Incertitude'), tip: t('How much the modelling methods disagree about suitability today (1981-2010 climate), current period only', "Dans quelle mesure les méthodes de modélisation divergent sur la convenance d'aujourd'hui (climat 1981-2010), période actuelle seulement"), go: () => onViewChange('uncertainty') },
    { k: 'future', on: view === 'future', label: t('Future (2071-2100)', 'Futur (2071-2100)'), tip: t("Predicted suitability for 2071-2100 under SSP3-7.0, kept to areas near the species' records and range", "Convenance prédite pour 2071-2100 selon le SSP3-7.0, limitée aux zones proches des mentions et de l'aire de l'espèce"), go: () => onViewChange('future') },
    { k: 'connectivity', on: view === 'connectivity', label: t('Future, with connectivity', 'Futur, avec connectivité'), tip: t("Predicted suitability for 2071-2100 under SSP3-7.0, kept to areas near the species' records and range, then limited by connectivity", "Convenance prédite pour 2071-2100 selon le SSP3-7.0, limitée aux zones proches des mentions et de l'aire de l'espèce, puis par la connectivité"), go: () => onViewChange('connectivity') },
  ];
  const fut = view === 'future' || view === 'connectivity';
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
        {views.map((v) => <button key={v.k} onClick={v.go} aria-pressed={v.on} {...tip(`v${v.k}`, v.tip)} className={seg(v.on)}>{v.label.replace(/(\d)-(\d)/g, '$1\u2011$2') /* non-breaking hyphen: on a phone the years wrap as one unit */}</button>)}
        {PROTO && <button onClick={() => onViewChange('categories')} aria-pressed={cats} {...tip('vcat', t('Compares today with 2100 (SSP3-7.0) and sorts every place into zones', "Compare aujourd'hui et 2100 (SSP3-7.0) et classe chaque lieu en zones"))} className={seg(cats)}>
          {t('Zones, current to future', 'Zones, actuel à futur')} <span className="ml-1 text-xs uppercase opacity-70">{t('prototype', 'prototype')}</span>
        </button>}
      </div>
      {/* The layers live in the right-hand column that SdmMap owns */}
      {slot && createPortal(<fieldset className="min-w-0 text-gray-700 flex flex-col gap-1.5">
        <legend className="sr-only">{t('Dots on the map', 'Points sur la carte')}</legend>
        {checkbox(onToggleObs, showObs, t('Observations by year', 'Observations par année'), tip('obs', t('GBIF observations as dots: baseline ones small, new ones larger', 'Observations GBIF en points : celles de référence petites, les nouvelles plus grosses')))}
        {/* The zones depend on the baseline years, so the slider stays when the dots are hidden */}
        {(showObs || cats) && <Timeline from={span[0]} to={span[1]} onChange={onSpanChange} lang={lang} />}
        {/* A different set from the dated observations above: fixed, undated, and not moved by the slider */}
        {checkbox(onToggleOcc, showOcc, t('GBIF records for the model', 'Mentions GBIF pour le modèle'), tip('train', t('The GBIF records gathered for the model, used or not; colour them by use, year, record type, source or precision', 'Les mentions GBIF rassemblées pour le modèle, utilisées ou non; colorez-les selon leur usage, leur année, leur type, leur source ou leur précision')), occBusy)}
        {showOcc && occErr && <p role="alert" className="text-xs text-red-700">{t('Could not load GBIF records. Try again later.', 'Impossible de charger les observations GBIF. Réessayez plus tard.')}</p>}
        {extra}
        <details className="min-w-0 text-xs leading-snug text-gray-600">
          <summary className="cursor-pointer text-sage-700 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-500">{t('How does this work?', 'Comment ça marche?')}</summary>
          {view === 'uncertainty' && <p className="mt-1">{t("Each map combines several modelling methods, and they don't always agree. This layer shows how much their predictions differ in each square, as the standard deviation of suitability (0 to 1 scale). Low uncertainty means the methods agree with each other, not that they are correct. Values fade to zero just outside the species' range, where the map is trimmed, so a pale band along the edge marks the trim, not agreement.", "Chaque carte combine plusieurs méthodes de modélisation, qui ne donnent pas toujours les mêmes résultats. Cette couche montre dans quelle mesure leurs prédictions diffèrent dans chaque carré, en écart type de la convenance (échelle de 0 à 1). Une faible incertitude signifie que les méthodes s'accordent entre elles, et non qu'elles sont exactes. Les valeurs s'estompent jusqu'à zéro juste à l'extérieur de l'aire de l'espèce, là où la carte est découpée\u00a0: une bande pâle en bordure indique ce découpage, et non un accord.")} <button type="button" onClick={onMethod} className="text-sage-700 underline cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-500">{t('More in the methodology', 'Plus dans la méthodologie')}</button></p>}
          {view !== 'uncertainty' && <p className="mt-1">{fut ? t(`The map is the model ensemble projected to 2071-2100 under SSP3-7.0 at 1 km, clipped${view === 'connectivity' ? ' with connectivity' : ''}.`, `La carte est l'ensemble de modèles projeté à 2071-2100 selon le SSP3-7.0 à 1 km, découpé${view === 'connectivity' ? ' avec la connectivité' : ''}.`) : CLASS.get(slug ?? '') === 'Plants' ? t('The map is a model ensemble for 1981-2010 at 1 km, clipped to areas with records.', 'La carte est un ensemble de modèles pour 1981-2010 à 1 km, découpé selon les zones avec observations.') : t('The map is a model ensemble for 1981-2010 at 1 km, clipped to the expert range plus areas with records.', "La carte est un ensemble de modèles pour 1981-2010 à 1 km, découpé selon l'aire d'experts et les zones avec observations.")}</p>}
          {settings && view !== 'categories' && <p className="mt-1">{settings}</p>}
          {(showObs || cats) && <p className="mt-1">{t('Pick the baseline years with the two handles. Observations from those years are what is taken as already known about where the species lives.', 'Choisissez les années de référence avec les deux poignées. Les observations de ces années représentent ce que l\'on sait déjà de la répartition de l\'espèce.')}</p>}
            {cats && <p className="mt-1">{t('A place counts as a Stronghold when a baseline observation lies within 40 km.', 'Un lieu est un Bastion si une observation de référence se trouve à moins de 40 km.')}</p>}
            {(showObs || cats) && <p className="mt-1">{t('Observations made after the baseline are new. They show as larger dots and test the map: did the species turn up where the model said it could?', 'Les observations faites après la référence sont nouvelles. Elles apparaissent en plus gros points et mettent la carte à l\'épreuve : l\'espèce est-elle apparue là où le modèle le prévoyait?')}</p>}
          <p className="mt-1">{(showObs || cats) ? t('The GBIF records for the model are a fixed set; the slider does not change them. The legend says what their colours mean.', 'Les mentions GBIF pour le modèle sont un ensemble fixe; le curseur ne les change pas. La légende explique leurs couleurs.') : t('The GBIF records for the model are a fixed set. The legend says what their colours mean.', 'Les mentions GBIF pour le modèle sont un ensemble fixe. La légende explique leurs couleurs.')}</p>
        </details>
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
