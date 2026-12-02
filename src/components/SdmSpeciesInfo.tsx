import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { sdmMetadataUrl } from '../data/sdmSource';

// The parts of the pipeline's metadata file shown here; every field is optional because the file is external
type Meta = {
  gbif_taxa?: { name?: string; url?: string }[];
  species?: string;
  taxonomy?: { summary?: string; notes?: string[] };
  photo?: { url?: string; attribution?: string; page?: string };
  inaturalist?: { url?: string };
  records?: { gbif_raw?: number; occupied_cells?: number; training_cells?: number };
  validation?: { auc_roc_spatial?: number; auc_pr_spatial?: number; spatial_block_km?: number; temporal?: { model_max_year?: number; new?: { AUCROC?: number | null; n_presence?: number } } };
  area_of_habitat?: { habitats?: string[] | string };
  run?: { date?: string };
};

// IUCN Habitats Classification Scheme 3.1, first level
const HABITATS: Record<string, [string, string]> = {
  1: ['Forest', 'Forêt'], 2: ['Savanna', 'Savane'], 3: ['Shrubland', 'Arbustaie'], 4: ['Grassland', 'Prairie'],
  5: ['Inland wetlands', 'Milieux humides intérieurs'], 6: ['Rocky areas', 'Zones rocheuses'], 7: ['Caves', 'Grottes'], 8: ['Desert', 'Désert'],
  9: ['Marine neritic', 'Marin néritique'], 10: ['Marine oceanic', 'Marin océanique'], 11: ['Deep sea floor', 'Fonds marins profonds'],
  12: ['Marine intertidal', 'Marin intertidal'], 13: ['Marine coastal', 'Marin côtier'], 14: ['Artificial land', 'Milieux terrestres artificiels'],
  15: ['Artificial waters', 'Milieux aquatiques artificiels'], 16: ['Introduced vegetation', 'Végétation introduite'],
};

// The pipeline marks scientific names with <i>; render those as italics and everything else as text, never as HTML
const withItalics = (s: string) => s.split(/<i>(.*?)<\/i>/).map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));

const Tile: React.FC<{ label: string; title?: string; children: React.ReactNode }> = ({ label, title, children }) => (
  <div className="bg-gray-50/70 p-3 rounded-lg border border-gray-100 text-xs text-gray-500" title={title}>
    <span className="block uppercase tracking-wider">{label}</span>
    <strong className="text-wood-900 mt-0.5 block">{children}</strong>
  </div>
);

export default function SdmSpeciesInfo({ slug, lang }: { slug: string; lang: 'EN' | 'FR' }) {
  const [loaded, setLoaded] = useState<{ slug: string; meta: Meta } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(sdmMetadataUrl(slug), { signal: ctl.signal })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(meta => setLoaded({ slug, meta }))
      .catch(() => {}); // no metadata file: the section keeps its name and status only
    return () => ctl.abort();
  }, [slug]);
  if (loaded?.slug !== slug) return null;

  const { meta } = loaded;
  const en = lang === 'EN';
  const nf = new Intl.NumberFormat(en ? 'en-CA' : 'fr-CA');
  const { photo, taxonomy, records, validation, run } = meta;
  const auc = (v: number) => v.toLocaleString(en ? 'en-CA' : 'fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const recent = validation?.temporal?.new, year = validation?.temporal?.model_max_year;
  // A species with a single habitat lists it as a bare string
  const habitats = [...new Set([meta.area_of_habitat?.habitats ?? []].flat().map(h => HABITATS[String(h).split('.')[0]]?.[en ? 0 : 1]).filter(Boolean))];
  const links = [
    ...(meta.gbif_taxa ?? []).filter(t => t.url).map(t => ({ href: t.url!, label: `GBIF: ${t.name ?? ''}` })),
    ...(meta.inaturalist?.url ? [{ href: meta.inaturalist.url, label: 'iNaturalist' }] : []),
  ];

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
        <div className="space-y-3 text-sm text-gray-600 leading-relaxed max-w-prose">
          {taxonomy?.summary && <p lang="en">{withItalics(taxonomy.summary)}</p>}
          {taxonomy?.notes?.map((n, i) => <p key={i} lang="en">{withItalics(n)}</p>)}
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
        {run?.date && <Tile label={en ? 'Layers produced' : 'Couches produites'}>{run.date}</Tile>}
      </div>
    </div>
  );
}
