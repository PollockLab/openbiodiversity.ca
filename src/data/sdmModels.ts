import { SDMModel, SpeciesStatuses } from '../types';
import { CLASS } from './sdmSource';
import { decodeUtf8ByteEscapes } from './utf8ByteEscapes.mjs';

type ManifestRow = { slug: string; sci: string; common?: string; fr?: string; class: string; statuses?: SpeciesStatuses };

// Manifest (public/sdm-species.json) is the source of truth; these only add French names and habitat text
const overrides: Record<string, Partial<Pick<SDMModel, 'commonName' | 'commonNameFr'>>> = {
  'rangifer-tarandus': { commonName: 'Caribou', commonNameFr: 'Caribou' },
  'gulo-gulo': { commonNameFr: 'Carcajou' },
  'lynx-canadensis': { commonNameFr: 'Lynx du Canada' },
  'ursus-arctos': { commonNameFr: 'Ours brun' },
  'martes-americana': { commonNameFr: "Martre d'Amérique" },
  'cardellina-canadensis': { commonNameFr: 'Paruline du Canada' },
  'contopus-cooperi': { commonNameFr: 'Moucherolle à côtés olive' },
  'strix-occidentalis': { commonNameFr: 'Chouette tachetée' },
  'poecile-hudsonicus': { commonNameFr: 'Mésange à tête brune' },
  'thamnophis-sirtalis': { commonNameFr: 'Couleuvre rayée' },
  'lithobates-sylvaticus': { commonNameFr: 'Grenouille des bois' },
  'pseudacris-maculata': { commonNameFr: 'Rainette faux-grillon boréale' }
};

const TAXON: Record<string, SDMModel['taxonGroup']> = { Birds: 'Bird', Mammals: 'Mammal', Reptiles: 'Reptile', Amphibians: 'Amphibian', Plants: 'Plant' };

export async function loadSdmSpecies(): Promise<SDMModel[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}sdm-species.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows: ManifestRow[] = await res.json();
  for (const r of rows) CLASS.set(r.slug, r.class);
  return rows.map(r => ({
    id: r.slug,
    ecccSlug: r.slug,
    scientificName: decodeUtf8ByteEscapes(r.sci),
    commonName: decodeUtf8ByteEscapes(r.common ?? r.sci),
    commonNameFr: r.fr ? decodeUtf8ByteEscapes(r.fr) : undefined,
    taxonGroup: TAXON[r.class],
    statuses: r.statuses,
    ...overrides[r.slug],
  }));
}
