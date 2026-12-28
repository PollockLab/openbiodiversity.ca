import type { Language } from './LanguageContext';

export const IDENTIFY_ORIGIN = 'https://id.openbiodiversity.ca/';
const IDENTIFY_ORIGIN_EXACT = 'https://id.openbiodiversity.ca';
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;
const ALLOWED_VIEWS = new Set(['suitability', 'uncertainty', 'future', 'zones', 'categories']);

export type SdmBridgeView = 'suitability' | 'uncertainty' | 'future' | 'zones' | 'categories';

export type IdentifyBridgeMessage =
  | { type: 'wtid:state'; hash: string }
  | { type: 'wtid:open-sdm'; slug: string; lat?: number; lon?: number; view?: SdmBridgeView };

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

export function identifyFullScreenUrl(
  lang: Language,
  species?: string | null,
  liveHash?: string | null,
): string {
  const cleanHash = liveHash && liveHash.startsWith('#') && liveHash.length > 1 ? liveHash : '';
  if (cleanHash) {
    return `${IDENTIFY_ORIGIN}?lang=${lang.toLowerCase()}${cleanHash}`;
  }
  const sp = species?.trim();
  const suffix = sp ? `#species=${encodeURIComponent(sp)}` : '';
  return `${IDENTIFY_ORIGIN}?lang=${lang.toLowerCase()}${suffix}`;
}

export function isTrustedIdentifyOrigin(origin: string, hostHostname?: string): boolean {
  if (origin === IDENTIFY_ORIGIN_EXACT) return true;
  if (hostHostname === '127.0.0.1' || hostHostname === 'localhost') {
    try {
      const u = new URL(origin);
      return (u.protocol === 'http:' || u.protocol === 'https:') &&
        (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
    } catch {
      return false;
    }
  }
  return false;
}

export function parseIdentifyMessage(data: unknown): IdentifyBridgeMessage | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  if (raw.type === 'wtid:state') {
    if (typeof raw.hash !== 'string' || raw.hash.length > 2048) return null;
    if (raw.hash !== '' && !raw.hash.startsWith('#')) return null;
    if (/[\r\n\0]/.test(raw.hash)) return null;
    return { type: 'wtid:state', hash: raw.hash };
  }
  if (raw.type === 'wtid:open-sdm') {
    if (typeof raw.slug !== 'string' || !SLUG_RE.test(raw.slug)) return null;
    const lat = typeof raw.lat === 'number' && Number.isFinite(raw.lat) && Math.abs(raw.lat) <= 90 ? raw.lat : undefined;
    const lon = typeof raw.lon === 'number' && Number.isFinite(raw.lon) && Math.abs(raw.lon) <= 180 ? raw.lon : undefined;
    const view = typeof raw.view === 'string' && ALLOWED_VIEWS.has(raw.view) ? (raw.view as SdmBridgeView) : undefined;
    return {
      type: 'wtid:open-sdm',
      slug: raw.slug,
      ...(lat !== undefined && lon !== undefined ? { lat, lon } : {}),
      ...(view ? { view } : {}),
    };
  }
  return null;
}

export function buildSdmExplorerHash(
  msg: { slug: string; lat?: number; lon?: number; view?: SdmBridgeView },
  lang: Language,
): string {
  const parts = [`sp=${encodeURIComponent(msg.slug)}`];
  if (msg.view && msg.view !== 'suitability') parts.push(`view=${msg.view}`);
  if (msg.lat !== undefined && msg.lon !== undefined) {
    const lat = msg.lat.toFixed(3);
    const lon = msg.lon.toFixed(3);
    parts.push(`at=7/${lat}/${lon}`, `pt=${lat},${lon}`);
  }
  if (lang === 'FR') parts.push('lang=fr');
  return `#sdm-explorer?${parts.join('&')}`;
}

export function parseObservationPin(pt: string | null): [number, number] | null {
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec((pt ?? '').trim());
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? [lon, lat]
    : null;
}

// Clear the header species chip when the embedded queue itself clears the species/taxa filter
// (for example via "Show all species" or "Clear filters"), without triggering on unresolved initial hashes.
export function shouldClearSpeciesChip(species: string | null, liveHash: string): boolean {
  if (!species || !liveHash.startsWith('#')) return false;
  return /(?:^#|&)lvl=/.test(liveHash) && !/(?:^#|&)(?:species|taxa)=/.test(liveHash);
}
