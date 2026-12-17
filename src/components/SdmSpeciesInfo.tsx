import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { sdmMetadataUrl } from '../data/sdmSource';
import { getIucnAssessmentUrl, getSpeciesInfoLinks } from '../data/sdmSpeciesLinks';
import { getMetadataSourceUrl, getSpeciesCountryStatuses, getSpeciesMetadataDetails, type SpeciesCountryStatuses, type SpeciesInfoMetadata } from '../data/sdmSpeciesMetadata';

type Meta = SpeciesInfoMetadata;

// IUCN Habitats Classification Scheme 3.1, first level
const HABITATS: Record<string, [string, string]> = {
  1: ['Forest', 'Forêt'], 2: ['Savanna', 'Savane'], 3: ['Shrubland', 'Arbustaie'], 4: ['Grassland', 'Prairie'],
  5: ['Inland wetlands', 'Milieux humides intérieurs'], 6: ['Rocky areas', 'Zones rocheuses'], 7: ['Caves', 'Grottes'], 8: ['Desert', 'Désert'],
  9: ['Marine neritic', 'Marin néritique'], 10: ['Marine oceanic', 'Marin océanique'], 11: ['Deep sea floor', 'Fonds marins profonds'],
  12: ['Marine intertidal', 'Marin intertidal'], 13: ['Marine coastal', 'Marin côtier'], 14: ['Artificial land', 'Milieux terrestres artificiels'],
  15: ['Artificial waters', 'Milieux aquatiques artificiels'], 16: ['Introduced vegetation', 'Végétation introduite'],
};

// IUCN Threats Classification Scheme 3.3, second level; finer codes show their parent's name in French
const THREATS_FR: Record<string, string> = {
  '1.1': 'Habitat et zones urbaines', '1.2': 'Zones commerciales et industrielles', '1.3': 'Zones de tourisme et de loisirs',
  '2.1': 'Cultures annuelles et pérennes non ligneuses', '2.2': 'Plantations de bois et de pâte', '2.3': 'Élevage et pâturage',
  '2.4': 'Aquaculture marine et d’eau douce', '3.1': 'Forage pétrolier et gazier', '3.2': 'Mines et carrières',
  '3.3': 'Énergie renouvelable', '4.1': 'Routes et voies ferrées', '4.2': 'Lignes de services publics',
  '4.3': 'Voies de navigation', '4.4': 'Couloirs aériens', '5.1': 'Chasse et piégeage d’animaux terrestres',
  '5.2': 'Cueillette de plantes terrestres', '5.3': 'Exploitation forestière et récolte de bois', '5.4': 'Pêche et récolte de ressources aquatiques',
  '6.1': 'Activités récréatives', '6.2': 'Guerre, troubles civils et exercices militaires', '6.3': 'Travail et autres activités',
  '7.1': 'Feux et suppression des feux', '7.2': 'Barrages et gestion de l’eau', '7.3': 'Autres modifications des écosystèmes',
  '8.1': 'Espèces et maladies exotiques envahissantes', '8.2': 'Espèces et maladies indigènes problématiques', '8.3': 'Matériel génétique introduit',
  '8.4': 'Espèces et maladies problématiques d’origine inconnue', '8.5': 'Maladies virales et à prions', '8.6': 'Maladies de cause inconnue',
  '9.1': 'Eaux usées domestiques et urbaines', '9.2': 'Effluents industriels et militaires', '9.3': 'Effluents agricoles et forestiers',
  '9.4': 'Déchets et ordures', '9.5': 'Polluants atmosphériques', '9.6': 'Énergie excédentaire (lumière, bruit, chaleur)',
  '10.1': 'Volcans', '10.2': 'Séismes et tsunamis', '10.3': 'Avalanches et glissements de terrain',
  '11.1': 'Déplacement et altération des habitats', '11.2': 'Sécheresses', '11.3': 'Températures extrêmes',
  '11.4': 'Tempêtes et inondations', '11.5': 'Autres effets', '12.1': 'Autre menace',
};

// IUCN use and trade categories; anything else stays as published
const USES_FR: Record<string, string> = {
  'food - human': 'Alimentation humaine', 'food - animal': 'Alimentation animale', 'medicine - human & veterinary': 'Médecine humaine et vétérinaire',
  'poisons': 'Poisons', 'manufacturing chemicals': 'Produits chimiques industriels', 'other chemicals': 'Autres produits chimiques', 'fuels': 'Combustibles',
  'fibre': 'Fibres', 'construction or structural materials': 'Matériaux de construction', 'wearing apparel, accessories': 'Vêtements et accessoires',
  'other household goods': 'Autres articles ménagers', 'handicrafts, jewellery, etc.': 'Artisanat, bijoux, etc.', 'pets/display animals, horticulture': 'Animaux de compagnie ou d’exposition, horticulture',
  'research': 'Recherche', 'sport hunting/specimen collecting': 'Chasse sportive et collecte de spécimens', 'establishing ex-situ production': 'Production ex situ',
  'other': 'Autre', 'unknown': 'Inconnu',
};

// The pipeline marks scientific names with <i>; render those as italics and everything else as text, never as HTML
const withItalics = (s: string) => s.split(/<i>(.*?)<\/i>/).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));

const Tile: React.FC<{ label: string; title?: string; href?: string; children: React.ReactNode }> = ({ label, title, href, children }) => {
  const content = (
    <div className="bg-gray-50/70 p-3 rounded-lg border border-gray-100 text-xs text-gray-500" title={title}>
      <span className="flex items-center justify-between gap-2 uppercase tracking-wider">
        {label}
        {href && <ExternalLink className="w-3 h-3 shrink-0" aria-hidden />}
      </span>
      <strong className="text-wood-900 mt-0.5 block">{children}</strong>
    </div>
  );
  return href
    ? <a href={href} target="_blank" rel="noreferrer" className="block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-500 hover:border-sage-300">{content}</a>
    : content;
};

export default function SdmSpeciesInfo({ slug, lang, onIucnAssessmentUrl, onCountryStatuses }: {
  slug: string;
  lang: 'EN' | 'FR';
  onIucnAssessmentUrl?: (slug: string, url?: string) => void;
  onCountryStatuses?: (slug: string, statuses: SpeciesCountryStatuses) => void;
}) {
  const [loaded, setLoaded] = useState<{ slug: string; meta: Meta } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(sdmMetadataUrl(slug), { signal: ctl.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(meta => {
        setLoaded({ slug, meta });
        onIucnAssessmentUrl?.(slug, getIucnAssessmentUrl(meta));
        onCountryStatuses?.(slug, getSpeciesCountryStatuses(meta));
      })
      .catch(() => {}); // no metadata file: the section keeps its name and status only
    return () => ctl.abort();
  }, [slug, onIucnAssessmentUrl, onCountryStatuses]);
  if (loaded?.slug !== slug) return null;

  const { meta } = loaded;
  const en = lang === 'EN';
  const nf = new Intl.NumberFormat(en ? 'en-CA' : 'fr-CA');
  const { photo, taxonomy, records, validation, run } = meta;
  const auc = (v: number) => v.toLocaleString(en ? 'en-CA' : 'fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const recent = validation?.temporal?.new, year = validation?.temporal?.model_max_year;
  // A species with a single habitat lists it as a bare string
  const habitats = [...new Set([meta.area_of_habitat?.habitats ?? []].flat().map(h => HABITATS[String(h).split('.')[0]]?.[en ? 0 : 1]).filter(Boolean))];
  const about = [taxonomy?.summary, ...(taxonomy?.notes ?? []), meta.predictors?.summary, meta.breeding_window?.summary]
    .map((part) => (typeof part === 'string' ? part.trim() : '')).filter(Boolean);
  const links = getSpeciesInfoLinks(meta);
  const metadataDetails = getSpeciesMetadataDetails(meta);
  const iucnAssessmentUrl = getIucnAssessmentUrl(meta);
  const threatUrl = metadataDetails.iucnThreats && getMetadataSourceUrl(metadataDetails.iucnThreats, meta.links, iucnAssessmentUrl);

  return (
    <div className="space-y-5 font-sans animate-fadeIn">
      <div className="flex flex-col sm:flex-row gap-5">
        {photo?.url && (
          <figure className="shrink-0 sm:w-56">
            <img src={photo.url} alt={meta.species ?? ''} loading="lazy" className="w-full aspect-square object-cover rounded-xl bg-gray-100" />
            {photo.attribution && (
              <figcaption className="mt-1 text-xs text-gray-500">
                {photo.page ? <a href={photo.page} target="_blank" rel="noreferrer" className="hover:underline">{photo.attribution}</a> : photo.attribution}
              </figcaption>
            )}
          </figure>
        )}
        <div className="flex-1 min-w-0 space-y-3 text-sm text-gray-600 leading-relaxed">
          {/* One paragraph, in the pipeline's English: how the species was named in the records, which predictors mattered most, and for birds how the breeding season was set */}
          {about.length > 0 && <p lang="en">{withItalics(about.join(' '))}</p>}
          {links.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {links.map(l => (
                <li key={l.href}>
                  <a href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sage-700 font-semibold hover:underline">
                    {l.label} <ExternalLink className="w-3 h-3" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {records?.gbif_raw != null && (
          <Tile label={en ? 'GBIF records' : 'Mentions GBIF'}
            title={en ? 'Records matched to this species, before thinning to one per 1 km cell' : "Mentions associées à l'espèce, avant de n'en garder qu'une par cellule de 1 km"}>
            {nf.format(records.gbif_raw)}
            {records.occupied_cells != null && <span className="block font-normal text-gray-500">{en ? `in ${nf.format(records.occupied_cells)} cells of 1 km` : `dans ${nf.format(records.occupied_cells)} cellules de 1 km`}</span>}
          </Tile>
        )}
        {typeof validation?.auc_roc_spatial === 'number' && (
          <Tile label="Validation (AUC)"
            title={en ? 'Area under the ROC curve on held-out spatial blocks; 0.5 is chance, 1 is perfect' : "Aire sous la courbe ROC sur des blocs spatiaux mis de côté; 0,5 correspond au hasard, 1 à un modèle parfait"}>
            {auc(validation.auc_roc_spatial)}
            {validation.spatial_block_km != null && <span className="block font-normal text-gray-500">{en ? `held-out ${validation.spatial_block_km} km blocks` : `blocs de ${validation.spatial_block_km} km mis de côté`}</span>}
          </Tile>
        )}
        {typeof recent?.AUCROC === 'number' && (
          <Tile label={en ? 'New records (AUC)' : 'Nouvelles mentions (AUC)'}
            title={en ? `Area under the ROC curve on records dated after ${year ?? 'the training period'}; 0.5 is chance, 1 is perfect` : `Aire sous la courbe ROC pour les mentions datées après ${year ?? "la période d'entraînement"}; 0,5 correspond au hasard, 1 à un modèle parfait`}>
            {auc(recent.AUCROC)}
            {recent.n_presence != null && <span className="block font-normal text-gray-500">{en ? `${nf.format(recent.n_presence)} records${year ? ` after ${year}` : ''}` : `${nf.format(recent.n_presence)} mentions${year ? ` après ${year}` : ''}`}</span>}
          </Tile>
        )}
        {habitats.length > 0 && (
          <Tile label={en ? 'IUCN habitats' : "Habitats (UICN)"}>{habitats.join(', ')}</Tile>
        )}
        {metadataDetails.iucnThreats && threatUrl && (
          <Tile
            label={en ? 'IUCN threats' : 'Menaces (UICN)'}
            title={[metadataDetails.iucnThreats.source, metadataDetails.iucnThreats.year_published, metadataDetails.iucnThreats.assessment_id ? `Assessment ${metadataDetails.iucnThreats.assessment_id}` : undefined].filter(Boolean).join(' · ')}
            href={threatUrl}
          >
            {[...new Set(metadataDetails.iucnThreats.threats.map((threat) => (en ? undefined : THREATS_FR[String(threat.code ?? '').split('.').slice(0, 2).join('.')]) ?? threat.name.trim()))].join(', ')}
          </Tile>
        )}
        {metadataDetails.uses.map((use, index) => {
          const href = getMetadataSourceUrl(use, meta.links, iucnAssessmentUrl);
          if (!href) return null;
          const indigenousPlantUses = /obiar|indigenous plant uses/i.test(use.source ?? '');
          const categories = use.categories
            .map((category) => category.category?.trim())
            .filter((category): category is string => Boolean(category));
          return (
            <Tile key={`${use.source ?? 'uses'}-${index}`} label={indigenousPlantUses ? (en ? 'Indigenous Plant Uses' : 'Utilisations des plantes autochtones') : (en ? 'Uses' : 'Utilisations')} title={use.citation ?? use.source} href={href}>
              {categories.map((c) => (en || indigenousPlantUses ? c : USES_FR[c.toLowerCase()] ?? c)).join(', ')}
            </Tile>
          );
        })}
        {run?.date && <Tile label={en ? 'Layers produced' : 'Couches produites'}>{run.date}</Tile>}
      </div>
    </div>
  );
}
