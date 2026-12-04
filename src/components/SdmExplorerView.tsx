import React, { useEffect, useState } from 'react';
import { Compass, ChevronDown, ChevronUp, ChevronRight } from 'lucide-react';
import { loadSdmSpecies } from '../data/sdmModels';
import { SDMModel } from '../types';
import SdmMap, { parseAt, View } from './SdmMap';
import SdmSidebar from './SdmSidebar';
import { occByOf } from './SdmOccColour';
import SdmSpeciesInfo from './SdmSpeciesInfo';
import { BASELINE, NEW_RUN } from '../data/sdmSource';
import { Span, DEFAULT_SPAN, LAST_YEAR, TIMELINE_START } from '../data/sdmTemporal';
import { useLanguage } from '../lib/LanguageContext';

const DEFAULT_SPECIES = 'rangifer-tarandus';
// Species, view, GBIF records, map position and language live in the hash as #sdm-explorer?sp=<id>&view=<categories|future|connectivity>&ev=<none|high>&span=<2016-2020>&train=1&pts=<role|year|basis>&obs=1&at=<zoom/lat/lng>&lang=fr; App.tsx routes on the part before "?"
const hashParam = (key: string) => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get(key);
const speciesFromHash = () => hashParam('sp') || DEFAULT_SPECIES;
// No view, or an unknown one, is the default clipped current map, so links from before the view existed still work
const viewFromHash = (): View => {
  const v = hashParam('view');
  return v === 'categories' || (NEW_RUN && (v === 'future' || v === 'connectivity')) ? v : 'suitability';
};
// Years are clamped to the timeline; a reversed or unreadable span (including the retired span=model) is the default
const spanFromHash = (): Span => {
  const sp = hashParam('span');
  const m = /^(\d{4})-(\d{4})$/.exec(sp ?? '');
  if (!m || +m[1] > +m[2]) return DEFAULT_SPAN;
  const clamp = (y: number) => Math.min(Math.max(y, TIMELINE_START), LAST_YEAR - 1);
  return [clamp(+m[1]), clamp(+m[2])];
};

const IUCN_LABELS: Record<string, [string, string]> = {
  LC: ['Least Concern', 'Préoccupation mineure'],
  NT: ['Near Threatened', 'Quasi menacée'],
  VU: ['Vulnerable', 'Vulnérable'],
  EN: ['Endangered', 'En danger'],
  CR: ['Critically Endangered', 'En danger critique'],
  DD: ['Data Deficient', 'Données insuffisantes'],
};

export default function SdmExplorerView() {
  const { lang } = useLanguage();
  const [selectedSdmId, setSelectedSdmId] = useState<string>(speciesFromHash);
  const [species, setSpecies] = useState<SDMModel[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>(viewFromHash);
  const [span, setSpan] = useState<Span>(spanFromHash);
  const [showOcc, setShowOcc] = useState(() => hashParam('train') === '1');
  const [occBy, setOccBy] = useState(() => occByOf(NEW_RUN ? hashParam('pts') : null));
  // By year is on in the categories view unless the link says obs=0, and off elsewhere unless it says obs=1
  const [obsChoice, setObsChoice] = useState<boolean | null>(() => { const o = hashParam('obs'); return o === '1' ? true : o === '0' ? false : null; });
  const showObs = obsChoice ?? view === 'categories';
  const [at, setAt] = useState(() => (parseAt(hashParam('at')) ? hashParam('at') : null));
  const [isExpanded, setIsExpanded] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => window.innerWidth >= 640); // the open list covers a phone-width map

  useEffect(() => {
    loadSdmSpecies()
      .then(list => {
        setSpecies(list);
        // An unknown species in the link falls back to the default, and a linked map position goes with it
        if (!list.some(s => s.id === speciesFromHash())) setAt(null);
        setSelectedSdmId(id => (list.find(s => s.id === id) ?? list.find(s => s.id === DEFAULT_SPECIES) ?? list[0])?.id ?? DEFAULT_SPECIES);
      })
      .catch(e => setLoadError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const cats = view === 'categories';
    const v = view === 'suitability' ? '' : `&view=${view}`;
    const sp = (cats || showObs) && span.join() !== DEFAULT_SPAN.join() ? `&span=${span.join('-')}` : '';
    window.history.replaceState(null, '', `#sdm-explorer?sp=${encodeURIComponent(selectedSdmId)}${v}${sp}${showOcc ? '&train=1' : ''}${showOcc && occBy !== 'range' ? `&pts=${occBy}` : ''}${showObs === (view === 'categories') ? '' : `&obs=${+showObs}`}${at ? `&at=${at}` : ''}${lang === 'FR' ? '&lang=fr' : ''}${NEW_RUN ? '&run=fractional' : ''}`);
  }, [selectedSdmId, view, span, showOcc, occBy, showObs, at, lang]);

  // Esc leaves expanded mode (the sidebar search consumes Esc while its list is open)
  useEffect(() => {
    if (!isExpanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsExpanded(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isExpanded]);

  // Collapsible accordion state
  const [isMethodologyOpen, setIsMethodologyOpen] = useState<boolean>(false);

  const nameOf = (s: SDMModel) => (lang === 'FR' && s.commonNameFr ? s.commonNameFr : s.commonName);

  const selectedSpecies = species.find(s => s.id === selectedSdmId);
  const iucn = selectedSpecies?.iucnStatus ? IUCN_LABELS[selectedSpecies.iucnStatus] : undefined;
  const selectedName = selectedSpecies && nameOf(selectedSpecies);

  const intro = (
    <p className="text-sm text-gray-500 mt-1 leading-relaxed font-sans">
            {lang === 'EN' 
            ? `These maps show where conditions are suitable for each species across Canada and the United States, at a resolution of 1 km. They come from species distribution models, which learn the conditions a species favours by relating the places it has been recorded to the climate, land cover, terrain and, for plants, soils found there. They then rate every square from unsuitable to highly suitable. Several modelling methods are combined into one map, and the uncertainty layer shows where they disagree. Maps are shown for the recent climate (1981–2010) and for the end of the century (2071–2100) under a high-emissions scenario (SSP3-7.0).`
              : `Ces cartes montrent, à une résolution de 1 km, où les conditions sont favorables à chaque espèce au Canada et aux États-Unis. Elles proviennent de modèles de distribution d'espèces, qui apprennent les conditions privilégiées par une espèce en reliant les endroits où elle a été observée au climat, à la couverture terrestre, au relief et, pour les plantes, aux sols qui s'y trouvent. Les modèles attribuent ensuite à chaque carré une valeur allant de défavorable à très favorable. Plusieurs méthodes de modélisation sont combinées en une seule carte, et la couche d'incertitude montre où elles divergent. Les cartes présentent le climat récent (1981–2010) et le climat de la fin du siècle (2071–2100) selon un scénario de fortes émissions (SSP3-7.0).`}
          </p>
  );

  return (
    <div className="space-y-8 pb-16">
      
      {/* Intro descriptive card */}
      <section className={`bg-white border border-gray-100 rounded-2xl card-shadow ${selectedSpecies ? 'px-4 py-2' : 'p-6 md:p-8'}`}>
        <div>
          <h1 className={`font-display font-semibold text-wood-900 tracking-tight ${selectedSpecies ? 'text-lg' : 'text-2xl sm:text-3xl'}`}>
            {lang === 'EN' ? "Species Distribution Models" : "Modèles de distribution d'espèces"}
          </h1>
          {selectedSpecies ? (<details className="text-sm font-sans"><summary className="cursor-pointer text-sage-700">{lang === 'EN' ? 'About these maps' : 'À propos de ces cartes'}</summary>{intro}</details>) : intro}
        </div>
      </section>

      {loadError && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 font-sans">
          {lang === 'EN' ? `Could not load the species list (${loadError}).` : `Impossible de charger la liste des espèces (${loadError}).`}
        </p>
      )}

      {/* Map with the species sidebar floating over it; expand mode fills the screen */}
      <section className={isExpanded
        ? 'fixed inset-0 z-50 w-screen h-screen bg-white'
        : 'relative w-full h-[clamp(420px,calc(100dvh-2rem),640px)] sm:h-[clamp(480px,calc(100dvh-2rem),680px)] rounded-2xl overflow-hidden card-shadow border border-gray-200 bg-white'}>
        {!isSidebarOpen && (
          <button type="button" onClick={() => setIsSidebarOpen(true)}
            title={lang === 'EN' ? 'Open species sidebar' : 'Ouvrir le panneau des espèces'}
            aria-label={lang === 'EN' ? 'Open species sidebar' : 'Ouvrir le panneau des espèces'}
            className="absolute top-3 left-3 z-30 w-8 h-8 bg-white/95 hover:bg-white rounded-lg shadow-md border border-gray-200 cursor-pointer flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-sage-500">
            <ChevronRight className="w-4 h-4 text-sage-700" />
          </button>
        )}
        {/* The species list holds hundreds of entries: let keyboard users jump past it. A button, not a #link, which would rewrite the page hash */}
        <button type="button" onClick={() => document.querySelector<HTMLElement>('#sdm-view-buttons button')?.focus()} className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-14 focus:z-40 focus:px-3 focus:py-1 focus:rounded-lg focus:bg-white focus:shadow-md focus:text-xs">
          {lang === 'EN' ? 'Skip to map controls' : 'Aller aux commandes de la carte'}
        </button>
        <div className={`absolute inset-y-0 left-0 z-20 w-72 sm:w-[310px] md:w-[350px] transition-transform duration-300 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <SdmSidebar lang={lang} species={species} loading={loading} selectedId={selectedSdmId} onSelect={(id) => { setSelectedSdmId(id); setAt(null); }} onCollapse={() => setIsSidebarOpen(false)} />
        </div>
        {/* The new run picks the range file by class, known only once the species list is in */}
        {(!NEW_RUN || !loading) && <SdmMap
          slug={selectedSpecies?.ecccSlug ?? selectedSdmId}
          showOcc={showOcc}
          onToggleOcc={() => setShowOcc(v => !v)}
          occBy={occBy}
          onOccBy={setOccBy}
          showObs={showObs}
          onToggleObs={() => setObsChoice(!showObs)}
          view={view}
          onViewChange={setView}
          span={span}
          onSpanChange={setSpan}
          at={at}
          onMoved={setAt}
          isExpanded={isExpanded}
          onToggleExpand={() => setIsExpanded(v => !v)}
          isSidebarOpen={isSidebarOpen}
        />}
      </section>

      {/* Selected Species attributes metadata and license below the map */}
      {selectedSpecies && (
        <section className="bg-white rounded-2xl p-6 space-y-5 shadow-md shadow-gray-300 animate-fadeIn">
          <div className="flex justify-between items-start gap-4 flex-wrap">
            <div>
              <h3 className="font-display font-semibold text-xl text-wood-900">
                {selectedName}
              </h3>
              <p className="font-sans text-sm italic text-sage-600 font-semibold mt-0.5">
                {selectedSpecies.scientificName}
              </p>
            </div>
            
            {selectedSpecies.iucnStatus && (
              <span className="bg-amber-50 text-amber-900 text-xs px-2.5 py-1 rounded-full font-sans font-bold border border-amber-200">
                IUCN: {selectedSpecies.iucnStatus}{iucn && ` ${iucn[lang === 'EN' ? 0 : 1]}`}
              </span>
            )}
          </div>

          {NEW_RUN && <SdmSpeciesInfo slug={selectedSpecies.ecccSlug ?? selectedSpecies.id} lang={lang} />}

          {/* Technical model parameters */}
          {/* The new run's panel lists the IUCN habitats instead */}
          {!NEW_RUN && selectedSpecies.habitatType && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-sans">
            <div className="bg-gray-50/70 p-3 rounded-lg border border-gray-100 text-xs text-gray-500">
              <span className="block text-xs text-gray-500 uppercase tracking-wider font-sans">
                {lang === 'EN' ? "Preferential Habitat" : "Habitat préférentiel"}
              </span>
              <strong className="text-wood-900 mt-0.5 block truncate font-sans" title={lang === 'FR' && selectedSpecies.habitatTypeFr ? selectedSpecies.habitatTypeFr : selectedSpecies.habitatType}>
                {lang === 'FR' && selectedSpecies.habitatTypeFr ? selectedSpecies.habitatTypeFr : selectedSpecies.habitatType}
              </strong>
            </div>
          </div>
          )}
        </section>
      )}

      {/* Map Specifics & Methodology Detail inside collapsible dropdown below the map */}
      <section className="bg-white rounded-2xl overflow-hidden shadow-md shadow-gray-300">
        <button
          onClick={() => setIsMethodologyOpen(!isMethodologyOpen)}
          className="w-full flex justify-between items-center px-6 py-4.5 text-left font-display font-semibold text-wood-950 transition-colors hover:bg-gray-50 focus:outline-none cursor-pointer"
        >
          <div className="flex items-center gap-2 text-sm sm:text-base">
            <Compass className="w-4.5 h-4.5 text-sage-600" />
            <span>{lang === 'EN' ? "Map Specifics & Methodology" : "Spécificités de la carte et méthodologie"}</span>
          </div>
          <div>
            {isMethodologyOpen ? (
              <ChevronUp className="w-4 h-4 text-gray-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-gray-400" />
            )}
          </div>
        </button>

        {isMethodologyOpen && (
          <div className="p-6 border-t border-gray-100 bg-white space-y-5 animate-fadeIn font-sans text-xs">
            <div className="grid grid-cols-1 gap-6 text-xs text-gray-500 leading-relaxed font-sans">
              <div className="space-y-2">
                <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? 'Occurrence data' : "Mentions d'occurrence"}
                </h5>
                <p>
                  {lang === 'EN'
                    ? "Records come from GBIF, which brings together museum and herbarium collections and observation platforms such as iNaturalist and eBird. We worked to remove records that could mislead the models, such as old records, imprecise locations, captive or cultivated individuals, introduced populations, likely misidentifications and location errors. Records that were left out still appear in the viewer, labelled with the reason. Species names were carefully matched across the different taxonomies used by GBIF and the expert range maps, so each species is modelled from its own records."
                    : "Les mentions proviennent de GBIF, qui rassemble des collections de musées et d'herbiers ainsi que des plateformes d'observation comme iNaturalist et eBird. Nous avons tenté de retirer les mentions susceptibles d'induire les modèles en erreur, notamment les mentions anciennes, les localisations imprécises, celles d'individus captifs ou cultivés, de populations introduites, les erreurs d'identification probables et les erreurs de localisation. Les mentions écartées restent visibles dans le visualiseur, accompagnées de la raison de leur exclusion. Les noms d'espèces ont été soigneusement harmonisés entre les différentes taxonomies utilisées par GBIF et les cartes d'aires d'experts, afin que chaque espèce soit modélisée à partir de ses propres mentions."}
                </p>
              </div>
              <div className="space-y-2">
                <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? "Clipping to the known range" : "Découpage selon l'aire connue"}
                </h5>
                <p>
                  {lang === 'EN' 
                    ? "Models predict suitable habitat wherever conditions fit, including places the species has never reached. The clipped maps keep predictions near where the species is known to live, based on its occurrence records and, for animals, expert range maps. Predictions fade with distance from that area, and the fade is tailored to each species."
                    : "Les modèles prédisent un habitat favorable partout où les conditions conviennent, y compris dans les endroits que l'espèce n'a jamais atteints. Les cartes découpées maintiennent les prédictions à proximité des endroits où l'espèce est connue pour vivre, d'après ses mentions d'occurrence et, pour les animaux, les cartes d'aires d'experts. Les prédictions diminuent à mesure qu'on s'éloigne de cette aire, et cette diminution est adaptée à chaque espèce."}
                </p>
              </div>
              <>
                <div className="space-y-2">
                  <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? "Future distribution & clip" : "Répartition future et découpage"}
                  </h5>
                  <p>
                    {lang === 'EN'
                      ? <>By the end of the century, many species are likely to shift beyond their current range. Our future maps project habitat suitability under a high-emissions climate scenario, showing where conditions may become more or less suitable as the climate changes. Suitable conditions alone don't mean a species can get there, so we limit the future predictions to areas a species could realistically reach. We extend its known range outward by the distance similar species have actually been observed to move in recent decades. Beyond that distance, predictions fade gradually, in the same way as the current clip. The future maps therefore highlight places that may become suitable <em>and</em> lie close enough to the current range for the species to plausibly reach them.</>
                      : <>À la fin du siècle, de nombreuses espèces devraient probablement se déplacer au-delà de leur aire actuelle. Nos cartes futures projettent la convenance de l'habitat selon un scénario climatique à fortes émissions, en montrant où les conditions pourraient devenir plus ou moins favorables à mesure que le climat change. Des conditions favorables ne signifient pas qu'une espèce puisse s'y rendre; nous limitons donc les prédictions futures aux zones qu'une espèce pourrait atteindre de façon réaliste. Nous étendons son aire connue vers l'extérieur selon la distance à laquelle des espèces similaires ont réellement été observées se déplacer au cours des dernières décennies. Au-delà de cette distance, les prédictions s'atténuent progressivement, comme pour le découpage actuel. Les cartes futures mettent donc en évidence les endroits où les conditions pourraient devenir favorables <em>et</em> qui sont assez proches de l'aire actuelle pour que l'espèce puisse vraisemblablement les atteindre.</>}
                  </p>
                </div>
                <div className="space-y-2">
                  <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? 'Connectivity' : 'Connectivité'}
                  </h5>
                  <p>
                    {lang === 'EN'
                      ? "The future clip assumes a species can spread the same distance in every direction. In reality, movement across a landscape is rarely that even. Cities, major roads, large lakes and rivers, and stretches of unsuitable habitat can slow or block a species' spread. The connectivity version of the future map accounts for this: it measures how far a species would have to travel through the landscape to reach new areas, rather than the straight-line distance. Barriers and poor habitat make a route longer, so areas behind them become harder to reach. Birds can fly over most human barriers, so these count for less for them. Connectivity can only narrow the future range, never expand it. It shows where a species could reach if the landscape slows its spread, and is shown alongside the standard future map rather than replacing it."
                      : "Le découpage futur suppose qu'une espèce peut se déplacer sur la même distance dans toutes les directions. En réalité, les déplacements dans un paysage sont rarement aussi uniformes. Les villes, les grandes routes, les grands lacs et les rivières, ainsi que les étendues d'habitat défavorable, peuvent ralentir ou bloquer la progression d'une espèce. La version avec connectivité de la carte future en tient compte : elle mesure la distance qu'une espèce devrait parcourir dans le paysage pour atteindre de nouvelles zones, plutôt que la distance en ligne droite. Les barrières et les habitats défavorables allongent le trajet; les zones situées derrière elles deviennent donc plus difficiles à atteindre. Les oiseaux peuvent survoler la plupart des barrières humaines, qui ont donc moins d'effet pour eux. La connectivité ne peut que réduire l'aire future, jamais l'étendre. Elle montre où une espèce pourrait se rendre si le paysage ralentit sa progression, et est présentée à côté de la carte future standard plutôt que de la remplacer."}
                  </p>
                </div>
                <div className="space-y-2">
                  <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? 'Uncertainty' : 'Incertitude'}
                  </h5>
                  <p>
                    {lang === 'EN'
                      ? "Each map combines several modelling methods, and they don't always agree. The uncertainty layer shows how much their predictions differ in each square. Where it is low, the methods give similar answers and the prediction is more reliable. Where it is high, they disagree, often in areas with few records or with conditions unlike those where the species has been recorded, so the map there should be read with more caution. This layer covers the current period only. Low uncertainty means the methods agree with each other, not that they are correct: they can all share the same blind spots, such as gaps in the records."
                      : "Chaque carte combine plusieurs méthodes de modélisation, qui ne donnent pas toujours les mêmes résultats. La couche d'incertitude montre dans quelle mesure leurs prédictions diffèrent dans chaque carré. Lorsque l'incertitude est faible, les méthodes donnent des résultats similaires et la prédiction est plus fiable. Lorsqu'elle est élevée, elles divergent, souvent dans les zones où il y a peu de mentions ou dont les conditions diffèrent de celles des endroits où l'espèce a été observée; la carte doit donc y être interprétée avec plus de prudence. Cette couche ne couvre que la période actuelle. Une faible incertitude signifie que les méthodes s'accordent entre elles, et non qu'elles sont exactes : elles peuvent toutes avoir les mêmes angles morts, par exemple des lacunes dans les mentions."}
                  </p>
                </div>
                <div className="space-y-2">
                  <h5 className="font-semibold text-wood-900 flex items-center gap-1.5 font-display text-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-sage-500" /> {lang === 'EN' ? 'Limitations' : 'Limites'}
                  </h5>
                  <p>
                    {lang === 'EN'
                      ? "These maps are estimates and should be read with some caution. The occurrence records they are built from are far more common near roads, cities and popular natural areas than in remote regions such as the North. The models account for some of this bias, but species may still be under-predicted where few people look. We filtered and screened the records carefully, yet some may still be misidentified, wrongly located, or come from captive or introduced individuals. Only records from North America were used, so species that also live farther south are modelled from part of their range."
                      : "Ces cartes sont des estimations et doivent être interprétées avec prudence. Les mentions d'occurrence sur lesquelles elles reposent sont beaucoup plus nombreuses près des routes, des villes et des sites naturels fréquentés que dans les régions éloignées, comme le Nord. Les modèles tiennent compte d'une partie de ce biais, mais la convenance de l'habitat pour certaines espèces peut encore être sous-estimée dans les endroits où peu de personnes font des observations. Nous avons soigneusement filtré et examiné les mentions, mais certaines peuvent tout de même être mal identifiées, mal localisées ou provenir d'individus captifs ou introduits. Seules les mentions d'Amérique du Nord ont été utilisées; les espèces qui vivent aussi plus au sud sont donc modélisées à partir d'une partie de leur aire."}
                  </p>
                  <p>
                    {lang === 'EN'
                      ? "A suitable area is not necessarily an occupied one: a species may be absent because of competitors, disease, or habitat details too fine to show on a 1 km map. The future maps carry further uncertainty. They rely on a single climate scenario, keep land use at today's state, and assume species will move as similar species have in recent decades, while real species may adapt, move or decline in ways these maps cannot capture. Finally, birds are mapped for the breeding season only, and species with too few records were not modelled."
                      : "Une zone favorable n'est pas nécessairement occupée : une espèce peut en être absente à cause de la compétition, de maladies ou de caractéristiques de l'habitat trop fines pour apparaître sur une carte à résolution de 1 km. Les cartes futures comportent une incertitude supplémentaire. Elles reposent sur un seul scénario climatique, conservent l'utilisation des terres dans son état actuel et supposent que les espèces se déplaceront comme l'ont fait des espèces similaires au cours des dernières décennies, alors qu'en réalité, elles pourraient s'adapter, se déplacer ou décliner d'une manière que ces cartes ne peuvent pas représenter. Enfin, les oiseaux sont cartographiés pour la saison de reproduction seulement, et les espèces pour lesquelles les mentions sont trop peu nombreuses n'ont pas été modélisées."}
                  </p>
                </div>
              </>
            </div>
          </div>
        )}
      </section>

    </div>
  );
}
