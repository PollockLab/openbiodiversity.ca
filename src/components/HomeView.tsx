import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Layers, ArrowRight, ScanSearch } from 'lucide-react';
import LogoIcon from './LogoIcon';
import CanadaMapIcon from './CanadaMapIcon';
import { useLanguage, type Language } from '../lib/LanguageContext';

// Lazy: MapLibre is most of the bundle and this map sits below the fold
const BaseMap = lazy(() => import('./BaseMap'));

type Copy = Record<Language, React.ReactNode>;

// Renders the map only once its slot nears the screen, so Home doesn't fetch MapLibre and tiles nobody scrolls to
function MapWhenNear() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: '400px' });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const slot = <div ref={ref} className="h-[550px] rounded-3xl bg-gray-100 shadow-xl" />;
  return near ? <Suspense fallback={slot}><BaseMap /></Suspense> : slot;
}

// Same tools and order as the header nav
const TOOLS: { tab: string; icon: React.ReactNode; title: Copy; desc: Copy; cta: Copy }[] = [
  {
    tab: 'blitz-gap',
    icon: <LogoIcon className="w-10 h-10" />,
    title: { EN: 'Blitz the Gap', FR: 'Blitz the Gap' },
    desc: {
      EN: 'A Canada-wide bioblitz to fill gaps in our knowledge of biodiversity, with a map of spatial gaps, species discoveries and conservation priorities.',
      FR: "Un bioblitz pancanadien pour combler les lacunes dans nos connaissances sur la biodiversité, avec une carte des lacunes spatiales, des découvertes d'espèces et des priorités de conservation.",
    },
    cta: { EN: 'Plan where to blitz', FR: 'Planifier votre blitz' },
  },
  {
    tab: 'useful-layers',
    icon: <Layers className="w-6 h-6" />,
    title: { EN: '10 useful layers for conservation', FR: '10 couches utiles pour la conservation' },
    desc: {
      EN: <>Key layers for conservation planning in Canada, developed with <a href="https://wcscanada.org/" target="_blank" rel="noopener noreferrer" className="relative z-10 text-sage-600 underline underline-offset-2">WCS Canada</a>. Stack them on one map, see where iNaturalist sampling is thin, and download GeoTIFFs for Canada or any area.</>,
      FR: <>Couches clés pour la planification de la conservation au Canada, développées avec <a href="https://wcscanada.org/" target="_blank" rel="noopener noreferrer" className="relative z-10 text-sage-600 underline underline-offset-2">WCS Canada</a>. Superposez-les sur une carte, repérez où l'échantillonnage iNaturalist est faible et téléchargez les GeoTIFF pour le Canada ou une zone choisie.</>,
    },
    cta: { EN: 'See 10 useful layers', FR: 'Voir les 10 couches utiles' },
  },
  {
    tab: 'sdm-explorer',
    icon: <CanadaMapIcon className="w-7 h-7" />,
    title: { EN: 'Species distribution models', FR: "Modèles de distribution d'espèces" },
    desc: {
      EN: 'Suitable habitat for mammals, birds, reptiles, amphibians and plants across Canada and the United States, for today and 2071–2100.',
      FR: "Habitat favorable pour les mammifères, oiseaux, reptiles, amphibiens et plantes au Canada et aux États-Unis, aujourd'hui et pour 2071–2100.",
    },
    cta: { EN: 'View distributions', FR: 'Voir les distributions' },
  },
  {
    tab: 'identify',
    icon: <ScanSearch className="w-6 h-6" />,
    title: { EN: 'What to identify next', FR: 'Quoi identifier ensuite' },
    desc: {
      EN: 'iNaturalist records across Canada that still need an ID, by province and ranked for Blitz the Gap.',
      FR: "Observations iNaturalist de partout au Canada qui attendent une identification, par province et classées pour Blitz the Gap.",
    },
    cta: { EN: 'Start identifying', FR: 'Commencer à identifier' },
  },
];

export default function HomeView() {
  const { lang } = useLanguage();

  return (
    <div className="space-y-12 pb-16">

      {/* Prime Hero Section */}
      <section className="relative overflow-hidden bg-white rounded-3xl p-8 md:p-12 shadow-md shadow-gray-300 animate-fadeIn">
        <div className="absolute top-0 right-0 w-80 h-80 bg-sage-50/40 rounded-full blur-3xl pointer-events-none" />

        <div className="w-full relative">

          <h1 className="font-display font-medium text-4xl sm:text-5xl text-wood-900 tracking-tight leading-[1.15] w-full">
            {lang === 'EN' ? "Canada's spatial biodiversity portal" : "Portail de biodiversité spatiale du Canada"}
          </h1>

          <p className="mt-6 text-sm sm:text-base text-gray-500 leading-relaxed w-full font-sans">
            {lang === 'EN' ? (
              <>
                Welcome to <strong className="text-wood-900 font-semibold font-display">openbiodiversity.ca</strong>, an open platform for spatial biodiversity data supported by the research of the <a href="https://qbiodiversity.org/" target="_blank" rel="noopener noreferrer" className="text-sage-600 hover:underline">Quantitative Biodiversity Lab</a> at McGill University.
              </>
            ) : (
              <>
                Bienvenue sur <strong className="text-wood-900 font-semibold font-display">openbiodiversity.ca</strong>, une plateforme ouverte pour les données de biodiversité spatiale soutenue par les recherches du <a href="https://qbiodiversity.org/" target="_blank" rel="noopener noreferrer" className="text-sage-600 hover:underline">Laboratoire de biodiversité quantitative</a> de l'Université McGill.
              </>
            )}
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
            <a href="#blitz-gap" className="inline-flex items-center gap-2 rounded-xl bg-sage-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-sage-900/20 transition-colors hover:bg-sage-700">
              {lang === 'EN' ? 'Take part in Blitz the Gap' : 'Participer à Blitz the Gap'}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
            <a href="#about" className="text-sm font-semibold text-sage-600 underline decoration-sage-100 decoration-2 underline-offset-4 transition-colors hover:decoration-sage-500">
              {lang === 'EN' ? 'About the project' : 'À propos du projet'}
            </a>
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="font-display font-semibold text-2xl text-wood-900 tracking-tight">
          {lang === 'EN' ? "Tools we offer" : "Outils disponibles"}
        </h2>

        <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-6">
          {TOOLS.map((tool) => (
            // The CTA's ::after covers the card, so a click anywhere on it follows the link
            <li key={tool.tab} className="group relative bg-white rounded-2xl p-6 shadow-md shadow-gray-300 flex flex-col gap-4 hover:scale-[1.01] transition-all duration-200">
              <div aria-hidden="true" className="w-12 h-12 bg-sage-50 text-sage-600 rounded-xl flex items-center justify-center overflow-hidden">
                {tool.icon}
              </div>
              <h3 className="font-display font-semibold text-base text-wood-900 text-balance">{tool.title[lang]}</h3>
              <p className="text-sm text-gray-500 leading-relaxed font-sans">{tool.desc[lang]}</p>
              <a
                href={`#${tool.tab}`}
                className="mt-auto pt-2 text-sm text-sage-600 font-semibold inline-flex items-center gap-1.5 hover:text-sage-700 after:absolute after:inset-0 after:rounded-2xl"
              >
                {tool.cta[lang]}
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Main Interactive Map Showcase segment */}
      <section className="space-y-6">
        <div>
          <h2 className="font-display font-semibold text-2xl text-wood-900 tracking-tight">
            {lang === 'EN' ? "Canada's biodiversity data" : "Données de biodiversité du Canada"}
          </h2>
          <p className="text-sm text-gray-500 mt-1 max-w-2xl text-pretty">
            {lang === 'EN'
              ? "Where iNaturalist observations have been recorded across Canada, by group. Zoom in for 100\u00a0m detail."
              : "Où les observations iNaturalist ont été faites au Canada, par groupe. Zoomez pour un détail de 100\u00a0m."}
          </p>
        </div>

        {/* Embedded clean Base Map using MapLibre with full satellite & terrain raster capability */}
        <MapWhenNear />
      </section>

    </div>
  );
}
