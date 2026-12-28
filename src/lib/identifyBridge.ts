import type { Language } from './LanguageContext';

export const IDENTIFY_ORIGIN = 'https://id.openbiodiversity.ca/';

export function identifySpeciesFromHash(hash: string): string | null {
  const query = hash.split('?')[1] ?? '';
  const sp = new URLSearchParams(query).get('sp')?.trim();
  return sp ? sp : null;
}

export function identifyTabHash(species: string): string {
  const clean = species.trim();
  return clean ? `#identify?sp=${encodeURIComponent(clean)}` : '#identify';
}

export function identifyIframeUrl(lang: Language, species?: string | null): string {
  const sp = species?.trim();
  const suffix = sp ? `#species=${encodeURIComponent(sp)}` : '';
  return `${IDENTIFY_ORIGIN}?embed=1&theme=light&lang=${lang.toLowerCase()}${suffix}`;
}

export function identifyFullScreenUrl(lang: Language, species?: string | null): string {
  const sp = species?.trim();
  const suffix = sp ? `#species=${encodeURIComponent(sp)}` : '';
  return `${IDENTIFY_ORIGIN}?lang=${lang.toLowerCase()}${suffix}`;
}
