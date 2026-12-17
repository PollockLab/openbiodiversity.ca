import type { SDMModel, SpeciesStatuses } from '../types';

export type SpeciesStatusAuthority = keyof SpeciesStatuses;
export type SpeciesStatusTone = 'critical' | 'threatened' | 'concern' | 'not-threatened' | 'unknown';

const IUCN_LABELS: Record<string, [string, string]> = {
  EX: ['Extinct', 'Éteinte'],
  EW: ['Extinct in the Wild', 'Éteinte à l’état sauvage'],
  CR: ['Critically Endangered', 'En danger critique'],
  EN: ['Endangered', 'En danger'],
  VU: ['Vulnerable', 'Vulnérable'],
  NT: ['Near Threatened', 'Quasi menacée'],
  LC: ['Least Concern', 'Préoccupation mineure'],
  DD: ['Data Deficient', 'Données insuffisantes'],
  NE: ['Not Evaluated', 'Non évaluée'],
};

const COSEWIC_LABELS: Record<string, string> = {
  x: 'Extinct',
  extinct: 'Extinct',
  xt: 'Extirpated',
  extirpated: 'Extirpated',
  e: 'Endangered',
  endangered: 'Endangered',
  t: 'Threatened',
  threatened: 'Threatened',
  sc: 'Special Concern',
  'special concern': 'Special Concern',
  nar: 'Not at Risk',
  'not at risk': 'Not at Risk',
  dd: 'Data Deficient',
  'data deficient': 'Data Deficient',
};

const COSEWIC_FR: Record<string, string> = {
  Extinct: 'Disparue',
  Extirpated: 'Disparue du pays',
  Endangered: 'En voie de disparition',
  Threatened: 'Menacée',
  'Special Concern': 'Préoccupante',
  'Not at Risk': 'Non en péril',
  'Data Deficient': 'Données insuffisantes',
};

// A national listing: its EN and FR names, tone, severity (lower is more severe) and tier.
// Tier 0 units decide the overall status; tier 1 (not a listing of the species itself, e.g. an experimental
// population or a review) and tier 2 (extinct) count only when no unit of a lower tier exists.
export interface CountryStatusInfo { en: string; fr: string; tone: SpeciesStatusTone; rank: number; tier: 0 | 1 | 2 }

const ESA_STATUSES: Record<string, CountryStatusInfo> = {
  extinction: { en: 'Delisted (extinct)', fr: 'Radiée (disparue)', tone: 'critical', rank: 0, tier: 2 },
  endangered: { en: 'Endangered', fr: 'En danger', tone: 'critical', rank: 1, tier: 0 },
  threatened: { en: 'Threatened', fr: 'Menacée', tone: 'threatened', rank: 2, tier: 0 },
  'proposed endangered': { en: 'Proposed endangered', fr: 'Proposée en danger', tone: 'concern', rank: 3, tier: 0 },
  'proposed threatened': { en: 'Proposed threatened', fr: 'Proposée menacée', tone: 'concern', rank: 4, tier: 0 },
  'similarity of appearance (endangered)': { en: 'Endangered (similarity of appearance)', fr: "En danger (similarité d'apparence)", tone: 'concern', rank: 5, tier: 1 },
  'similarity of appearance (threatened)': { en: 'Threatened (similarity of appearance)', fr: "Menacée (similarité d'apparence)", tone: 'concern', rank: 6, tier: 1 },
  'experimental population, non essential': { en: 'Experimental population', fr: 'Population expérimentale', tone: 'unknown', rank: 7, tier: 1 },
  'under review': { en: 'Under review', fr: "À l'étude", tone: 'unknown', rank: 8, tier: 1 },
  recovery: { en: 'Delisted (recovered)', fr: 'Radiée (rétablie)', tone: 'not-threatened', rank: 9, tier: 1 },
};

// NOM-059 categories by code: E, P, A, Pr
const NOM059_STATUSES: Record<string, CountryStatusInfo> = {
  e: { en: 'Probably extinct in the wild', fr: "Probablement disparue à l'état sauvage", tone: 'critical', rank: 0, tier: 2 },
  p: { en: 'Endangered', fr: 'En danger de disparition', tone: 'critical', rank: 1, tier: 0 },
  a: { en: 'Threatened', fr: 'Menacée', tone: 'threatened', rank: 2, tier: 0 },
  pr: { en: 'Special protection', fr: 'Protection spéciale', tone: 'concern', rank: 3, tier: 0 },
};

const unknownStatus = (raw: string): CountryStatusInfo => ({ en: raw.trim(), fr: raw.trim(), tone: 'unknown', rank: 99, tier: 0 });
export const esaStatusInfo = (raw: string): CountryStatusInfo => ESA_STATUSES[normalize(raw).replace(/\s*,\s*/g, ', ')] ?? unknownStatus(raw);
export const nom059StatusInfo = (code: string): CountryStatusInfo => NOM059_STATUSES[code.trim().toLowerCase()] ?? unknownStatus(code);

export const STATUS_TONE_CLASSES: Record<SpeciesStatusTone, string> = {
  critical: 'bg-red-50 text-red-700 border border-red-200',
  threatened: 'bg-amber-50 text-amber-800 border border-amber-200',
  concern: 'bg-yellow-50 text-yellow-800 border border-yellow-200',
  'not-threatened': 'bg-sage-50 text-sage-800 border border-sage-200',
  unknown: 'bg-gray-100 text-gray-600 border border-gray-200',
};

const normalize = (value: string) => value.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase();

/** The full COSEWIC status name for a code or name ('E' and 'Endangered' both give 'Endangered'); unknown values are returned trimmed. */
export function cosewicStatusName(raw: string): string {
  return COSEWIC_LABELS[normalize(raw)] ?? raw.trim();
}

const COSEWIC_SEVERITY = ['Extinct', 'Extirpated', 'Endangered', 'Threatened', 'Special Concern', 'Data Deficient', 'Not at Risk'];

/** Lower is more severe; unknown statuses rank after all known ones. */
export function cosewicSeverityRank(raw: string): number {
  const index = COSEWIC_SEVERITY.indexOf(cosewicStatusName(raw));
  return index === -1 ? COSEWIC_SEVERITY.length : index;
}

// A real IUCN Red List assessment always wins over the Bachman et al. 2024 prediction.
// 'NE' (Not Evaluated) or a blank value means there is no assessment, so the prediction still shows.
export function hasIucnAssessment(statuses?: SpeciesStatuses): boolean {
  const iucn = statuses?.iucn?.trim().toUpperCase();
  return !!iucn && iucn !== 'NE';
}

export function hasBachmanPlantThreatBadge(taxonGroup: SDMModel['taxonGroup'], statuses?: SpeciesStatuses): boolean {
  const predictedThreat = statuses?.bachman2024?.predictedThreat;
  return taxonGroup === 'Plant'
    && !hasIucnAssessment(statuses)
    && typeof predictedThreat === 'string'
    && normalize(predictedThreat) === 'threatened';
}

export function iucnStatusName(code: string, lang: 'EN' | 'FR' = 'EN'): string {
  return IUCN_LABELS[code.toUpperCase()]?.[lang === 'EN' ? 0 : 1] ?? code;
}

export function iucnStatusTone(code: string): SpeciesStatusTone {
  switch (code.trim().toUpperCase()) {
    case 'EX':
    case 'EW':
    case 'CR':
    case 'EN':
      return 'critical';
    case 'VU':
      return 'threatened';
    case 'NT':
      return 'concern';
    case 'LC':
      return 'not-threatened';
    default:
      return 'unknown';
  }
}

export interface SpeciesStatusEntry {
  authority: SpeciesStatusAuthority;
  label: string;
  value: string;
  displayValue: string;
  href?: string;
  tone: SpeciesStatusTone;
  title: string;
}

const BACHMAN_2024_DOI_URL = 'https://doi.org/10.1111/nph.19592';

export function getSpeciesStatusEntries(statuses?: SpeciesStatuses, lang: 'EN' | 'FR' = 'EN', iucnAssessmentUrl?: string): SpeciesStatusEntry[] {
  if (!statuses) return [];
  const entries: SpeciesStatusEntry[] = [];

  const iucn = statuses.iucn?.trim();
  if (iucn) {
    const name = iucnStatusName(iucn, lang);
    const org = lang === 'FR' ? 'UICN' : 'IUCN';
    entries.push({
      authority: 'iucn',
      label: 'IUCN',
      value: iucn,
      displayValue: `${org}: ${name}`,
      ...(iucnAssessmentUrl ? { href: iucnAssessmentUrl } : {}),
      tone: iucnStatusTone(iucn),
      title: `${org}: ${iucn} (${name})`,
    });
  }

  const cosewic = statuses.cosewic;
  const rawCosewic = typeof cosewic?.status === 'string' ? cosewic.status.trim() : '';
  if (rawCosewic) {
    const normalized = normalize(rawCosewic);
    const status = COSEWIC_LABELS[normalized] ?? rawCosewic;
    const scope = cosewic.scope?.trim();
    const value = `${status}${scope ? ` (${scope})` : ''}`;
    const tone: SpeciesStatusTone = ['x', 'extinct', 'xt', 'extirpated', 'e', 'endangered'].includes(normalized)
      ? 'critical'
      : ['t', 'threatened'].includes(normalized)
        ? 'threatened'
        : ['sc', 'special concern'].includes(normalized)
          ? 'concern'
          : ['nar', 'not at risk'].includes(normalized)
            ? 'not-threatened'
            : 'unknown';
    const details = [cosewic.date, cosewic.source].filter((part) => part?.trim()).join('; ');
    const shown = lang === 'FR' ? `${COSEWIC_FR[status] ?? status}${scope ? ` (${scope})` : ''}` : value;
    const label = lang === 'FR' ? 'Canada (COSEPAC)' : 'Canada (COSEWIC)';
    entries.push({
      authority: 'cosewic',
      label,
      value,
      displayValue: `${label}: ${shown}`,
      tone,
      title: `${label}: ${shown}${details ? `; ${details}` : ''}`,
    });
  }

  const esa = statuses.usEsa;
  if (esa?.status?.trim()) {
    const info = esaStatusInfo(esa.status);
    const shown = lang === 'FR' ? info.fr : info.en;
    const label = lang === 'FR' ? 'États-Unis (ESA)' : 'USA (ESA)';
    const details = [esa.entity, esa.date && `${lang === 'FR' ? 'inscrite' : 'listed'} ${esa.date}`, esa.source].filter((part) => part?.trim()).join('; ');
    entries.push({
      authority: 'usEsa',
      label,
      value: esa.status.trim(),
      displayValue: `${label}: ${shown}`,
      ...(esa.url ? { href: esa.url } : {}),
      tone: info.tone,
      title: `${label}: ${shown}${details ? `; ${details}` : ''}`,
    });
  }

  const nom = statuses.mxNom059;
  if (nom?.status?.trim()) {
    const info = nom059StatusInfo(nom.status);
    const shown = lang === 'FR' ? info.fr : info.en;
    const label = lang === 'FR' ? 'Mexique (NOM-059)' : 'Mexico (NOM-059)';
    entries.push({
      authority: 'mxNom059',
      label,
      value: nom.status.trim(),
      displayValue: `${label}: ${shown}`,
      tone: info.tone,
      title: `${label}: ${shown} (${nom.status.trim()})${nom.source?.trim() ? `; ${nom.source.trim()}` : ''}`,
    });
  }

  const bachman = statuses.bachman2024;
  const predictedThreat = typeof bachman?.predictedThreat === 'string' ? bachman.predictedThreat.trim() : '';
  if (predictedThreat && !hasIucnAssessment(statuses)) {
    const normalized = normalize(predictedThreat);
    const displayValue = normalized === 'not threatened'
      ? 'Predicted: Not Threatened'
      : normalized === 'threatened'
        ? 'Predicted Threatened'
        : `Predicted: ${predictedThreat}`;
    const probability = bachman.probabilityThreatened;
    const interval = bachman.interval95;
    const details = [
      bachman.confidence?.trim(),
      typeof probability === 'number' ? `probability threatened ${(probability * 100).toFixed(1)}%` : undefined,
      interval ? `95% interval ${(interval[0] * 100).toFixed(1)}–${(interval[1] * 100).toFixed(1)}%` : undefined,
      bachman.source?.trim(),
    ].filter(Boolean).join('; ');
    entries.push({
      authority: 'bachman2024',
      label: 'Bachman et al. 2024 (predicted)',
      value: predictedThreat,
      displayValue,
      href: BACHMAN_2024_DOI_URL,
      tone: normalized === 'threatened' ? 'threatened' : normalized === 'not threatened' ? 'not-threatened' : 'unknown',
      title: `${displayValue}${details ? `; ${details}` : ''}; ${'Bachman et al. 2024 (predicted)'}`,
    });
  }

  return entries;
}
