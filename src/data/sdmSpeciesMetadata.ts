import type { SpeciesMetadataLink } from './sdmSpeciesLinks';
import type { SpeciesStatuses } from '../types';
import { cosewicSeverityRank, cosewicStatusName, esaStatusInfo, nom059StatusInfo } from './sdmStatuses';

export type MetadataSource = {
  source?: string;
  url?: string;
  source_url?: string;
  doi?: string;
  citation?: string;
};

export type IucnThreat = {
  code?: string;
  name?: string;
  class?: string;
  subclass?: string | null;
  timing?: string;
  scope?: string | null;
  severity?: string | null;
  stresses?: string[];
};

export type IucnThreatData = MetadataSource & {
  assessment_id?: number;
  year_published?: number;
  threats?: IucnThreat[] | null;
};

export type SpeciesUseCategory = {
  category?: string;
  code?: string;
  scales?: string[];
  records?: number;
  peoples?: number;
};

export type SpeciesUse = MetadataSource & {
  crop_wild_relative?: boolean;
  categories?: SpeciesUseCategory[] | null;
};

export type CosewicUnit = {
  name?: string;
  population?: string | null;
  status?: string;
  assessment_date?: string;
  range?: string;
};

export type CosewicData = MetadataSource & {
  units?: CosewicUnit[] | null;
};

export type EsaUnit = {
  name?: string;
  entity?: string | null;
  status?: string;
  status_category?: string;
  listing_date?: string | null;
  url?: string;
};

export type EsaData = MetadataSource & { units?: EsaUnit[] | null };

export type Nom059Unit = {
  name?: string;
  category?: string;
  category_label?: string;
  endemic_to_mexico?: boolean;
};

export type Nom059Data = MetadataSource & { units?: Nom059Unit[] | null };

export type SpeciesCosewicStatus = {
  status: string;
  date?: string;
  source?: string;
};

export type SpeciesInfoMetadata = {
  gbif_taxa?: { name?: string; url?: string; rank?: string; taxonomicRank?: string; type?: string }[];
  species?: string;
  taxonomy?: { summary?: string; notes?: string[] };
  photo?: { url?: string; attribution?: string; page?: string };
  links?: SpeciesMetadataLink[];
  iucn?: { url?: string } | null;
  inaturalist?: { url?: string };
  records?: { gbif_raw?: number; occupied_cells?: number; training_cells?: number };
  validation?: { auc_roc_spatial?: number; auc_pr_spatial?: number; spatial_block_km?: number; temporal?: { model_max_year?: number; new?: { AUCROC?: number | null; n_presence?: number } } };
  area_of_habitat?: { habitats?: string[] | string };
  run?: { date?: string };
  iucn_threats?: IucnThreatData | null;
  uses?: SpeciesUse[] | null;
  cosewic?: CosewicData | null;
  us_esa?: EsaData | null;
  mx_nom059?: Nom059Data | null;
  predictors?: { summary?: string; source?: string } | null;
  breeding_window?: { summary?: string; source?: string } | null;
};

export type SpeciesMetadataDetails = {
  iucnThreats?: IucnThreatData & { threats: IucnThreat[] };
  uses: (SpeciesUse & { categories: SpeciesUseCategory[] })[];
  cosewicStatus?: SpeciesCosewicStatus;
};

const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const UNKNOWN_THREAT = /\b(?:unknown|unrecorded|unspecified|not\s+specified|not\s+recorded|not\s+reported|not\s+available|not\s+applicable|not\s+assessed|no\s+data|no\s+information|missing|none|n\/?a)\b/i;

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

// One overall status from a country's assessed units (populations, subspecies, listed entities):
// only units of the lowest tier present count (e.g. living before extinct); the status most of them share wins,
// a tie goes to the more severe status, and the unit returned is the latest-dated one with that status.
export function pickOverallUnit<U>(units: U[], by: { key: (u: U) => string; tier: (u: U) => number; rank: (u: U) => number; date?: (u: U) => number }): U {
  const lowest = Math.min(...units.map(by.tier));
  const groups = new Map<string, { count: number; latest: U }>();
  for (const unit of units.filter((u) => by.tier(u) === lowest)) {
    const key = by.key(unit);
    const group = groups.get(key);
    if (!group) groups.set(key, { count: 1, latest: unit });
    else {
      group.count += 1;
      if (by.date && by.date(unit) > by.date(group.latest)) group.latest = unit;
    }
  }
  return [...groups.values()].reduce((best, group) => {
    if (group.count !== best.count) return group.count > best.count ? group : best;
    return by.rank(group.latest) < by.rank(best.latest) ? group : best;
  }).latest;
}

const sameName = (a?: string, b?: string) => hasText(a) && hasText(b) && a.trim().toLowerCase() === b.trim().toLowerCase();

// ESA listing dates come as MM-DD-YYYY
const esaDateOrder = (value?: string | null) => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value?.trim() ?? '');
  return m ? Number(m[3]) * 10000 + Number(m[1]) * 100 + Number(m[2]) : Number.NEGATIVE_INFINITY;
};

export function getSpeciesEsaStatus(speciesName: string | undefined, data?: EsaData | null): SpeciesStatuses['usEsa'] {
  const units = (Array.isArray(data?.units) ? data.units : []).filter((unit): unit is EsaUnit & { status: string } => hasText(unit?.status));
  if (!units.length) return undefined;
  const speciesWide = units.filter((unit) => sameName(unit.name, speciesName));
  const unit = pickOverallUnit(speciesWide.length ? speciesWide : units, {
    key: (u) => esaStatusInfo(u.status).en.toLowerCase(),
    tier: (u) => esaStatusInfo(u.status).tier,
    rank: (u) => esaStatusInfo(u.status).rank,
    date: (u) => esaDateOrder(u.listing_date),
  });
  return {
    status: unit.status.trim(),
    ...(hasText(unit.entity) ? { entity: unit.entity.trim() } : {}),
    ...(hasText(unit.listing_date) ? { date: unit.listing_date.trim() } : {}),
    ...(hasText(data?.source) ? { source: data.source.trim() } : {}),
    ...(safeHttpUrl(unit.url) ? { url: unit.url } : {}),
  };
}

export function getSpeciesNom059Status(speciesName: string | undefined, data?: Nom059Data | null): SpeciesStatuses['mxNom059'] {
  const units = (Array.isArray(data?.units) ? data.units : []).filter((unit): unit is Nom059Unit & { category: string } => hasText(unit?.category));
  if (!units.length) return undefined;
  const speciesWide = units.filter((unit) => sameName(unit.name, speciesName));
  const unit = pickOverallUnit(speciesWide.length ? speciesWide : units, {
    key: (u) => u.category.trim().toLowerCase(),
    tier: (u) => nom059StatusInfo(u.category).tier,
    rank: (u) => nom059StatusInfo(u.category).rank,
  });
  return { status: unit.category.trim(), ...(hasText(data?.source) ? { source: data.source.trim() } : {}) };
}

// The national statuses read from a species' metadata file, for the badges above the map
export type SpeciesCountryStatuses = Pick<SpeciesStatuses, 'cosewic' | 'usEsa' | 'mxNom059'>;
export function getSpeciesCountryStatuses(meta: SpeciesInfoMetadata): SpeciesCountryStatuses {
  const cosewic = getSpeciesCosewicStatus(meta.species, meta.cosewic);
  const usEsa = getSpeciesEsaStatus(meta.species, meta.us_esa);
  const mxNom059 = getSpeciesNom059Status(meta.species, meta.mx_nom059);
  return { ...(cosewic ? { cosewic } : {}), ...(usEsa ? { usEsa } : {}), ...(mxNom059 ? { mxNom059 } : {}) };
}

const isCosewicLost = (status: string) => ['extinct', 'extirpated'].includes(cosewicStatusName(status).toLowerCase());

function assessmentDateOrder(value?: string): number {
  if (!hasText(value)) return Number.NEGATIVE_INFINITY;
  const isoDate = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(value.trim());
  if (isoDate) return Number(isoDate[1]) * 10000 + Number(isoDate[2]) * 100 + Number(isoDate[3]);

  const year = /\b(?:19|20)\d{2}\b/.exec(value)?.[0];
  if (!year) return Number.NEGATIVE_INFINITY;
  const monthName = /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec)\b/i.exec(value)?.[0].toLowerCase();
  const month = monthName ? MONTHS[monthName] : 0;
  const day = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(value.replace(year, ''))?.[1] ?? '0';
  return Number(year) * 10000 + month * 100 + Number(day);
}

export function getSpeciesCosewicStatus(speciesName: string | undefined, data?: CosewicData | null): SpeciesCosewicStatus | undefined {
  const units = (Array.isArray(data?.units) ? data.units : [])
    .filter((unit): unit is CosewicUnit & { status: string } => hasText(unit?.status));
  if (!units.length) return undefined;

  const speciesWide = hasText(speciesName)
    ? units.filter((unit) => unit.name?.trim().toLowerCase() === speciesName.trim().toLowerCase() && !hasText(unit.population))
    : [];
  const candidates = speciesWide.length ? speciesWide : units;

  // The overall status is the one most units share. Extinct and Extirpated units are left out
  // unless every unit is Extinct or Extirpated, so a lost population never stands for a living species.
  // A tie goes to the more severe status. The date shown is the latest among units with that status.
  const latest = pickOverallUnit(candidates, {
    key: (unit) => cosewicStatusName(unit.status).toLowerCase(),
    tier: (unit) => (isCosewicLost(unit.status) ? 2 : 0),
    rank: (unit) => cosewicSeverityRank(unit.status),
    date: (unit) => assessmentDateOrder(unit.assessment_date),
  });
  return {
    status: latest.status.trim(),
    ...(hasText(latest.assessment_date) ? { date: latest.assessment_date.trim() } : {}),
    ...(hasText(data?.source) ? { source: data.source.trim() } : {}),
  };
}

export function getSpeciesMetadataDetails(meta: SpeciesInfoMetadata): SpeciesMetadataDetails {
  const rawThreats = meta.iucn_threats?.threats;
  const threats = (Array.isArray(rawThreats) ? rawThreats : [])
    .filter((threat): threat is IucnThreat & { name: string } => hasText(threat?.name))
    .filter((threat) => threat.name.trim().toLowerCase() !== 'other' && !UNKNOWN_THREAT.test(threat.name));

  const uses = (Array.isArray(meta.uses) ? meta.uses : [])
    .map((use) => ({
      ...use,
      categories: (Array.isArray(use.categories) ? use.categories : [])
        .filter((category) => hasText(category?.category)),
    }))
    .filter((use) => use.categories.length > 0);

  return {
    iucnThreats: threats.length && meta.iucn_threats
      ? { ...meta.iucn_threats, threats }
      : undefined,
    uses,
    cosewicStatus: getSpeciesCosewicStatus(meta.species, meta.cosewic),
  };
}

function safeHttpUrl(value?: string): string | undefined {
  if (!hasText(value)) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? value : undefined;
  } catch {
    return undefined;
  }
}

export function getMetadataSourceUrl(
  source: MetadataSource,
  links: SpeciesMetadataLink[] = [],
  iucnAssessmentUrl?: string,
): string | undefined {
  const explicit = safeHttpUrl(source.url) ?? safeHttpUrl(source.source_url);
  if (explicit) return explicit;

  const sourceName = source.source?.toLowerCase() ?? '';
  const matchedLink = links.find((link) => {
    const linkSource = link.source?.toLowerCase().trim();
    return link.url && linkSource && sourceName.split(/[^a-z0-9]+/).includes(linkSource);
  });
  const linkedUrl = safeHttpUrl(matchedLink?.url);
  if (linkedUrl) return linkedUrl;

  if (sourceName.includes('iucn')) {
    const assessmentUrl = safeHttpUrl(iucnAssessmentUrl);
    if (assessmentUrl) return assessmentUrl;
  }

  const doiText = `${source.doi ?? ''} ${source.citation ?? ''}`;
  const doi = doiText.match(/10\.\d{4,9}\/[^\s)\]},;]+/i)?.[0].replace(/[.,]+$/, '');
  return doi ? `https://doi.org/${doi}` : undefined;
}
