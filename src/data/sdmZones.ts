import { TILER_TILES, TITILER_BASE, tilerFetch, sdmFile, sdmMetadataUrl } from './sdmSource';

// SDM zones from the modelling pipeline: one byte COG per period in each species' viewer folder, nodata 255.
// The present file holds zones 1-4; the future file holds only the changes, 5-8, and is drawn over it:
// Climate risk lies over Confirmed and Range extension, Climate watch over Expected and Potential range,
// and Potential colonization and Newly suitable over cells that are unsuitable today. Unsuitable (9) is never stored
export type ZonePeriod = 'present' | 'future';

// Two cut-offs ship side by side: 'maxsss' (the ensemble's max sensitivity + specificity threshold, the default) and 'records'
// (the suitability that 95% of the species' record cells reach, effort-weighted); species with too few records have only maxsss
export type ZoneSet = 'maxsss' | 'records';
// For now only the records zones are shown, with no cut-off switch, and a species without them has no zones.
// To bring MaxSSS back: ZONE_SETS = ['maxsss', 'records'] (the switch returns with it) and ZONE_SET = 'maxsss' to make it the default again
export const ZONE_SET: ZoneSet = 'records';
export const ZONE_SETS: ZoneSet[] = ['records'];

const ZONE_FILES: Record<ZonePeriod, string> = { present: '1km_1981-2010', future: '1km_2071-2100-ssp370' };
// The tiler caches COGs by URL; bump this whenever the zone files are overwritten under the same names
const ZONE_VERSION = '2026-12-11';
export const zoneCogUrl = (slug: string, period: ZonePeriod, set: ZoneSet = ZONE_SET) =>
  `${sdmFile(slug, `sdm-zones-${set}_${ZONE_FILES[period]}_v1.tif`)}?v=${ZONE_VERSION}`;

type L = [string, string]; // EN, FR
// Code, names and colour, in the order of the reference figure; the colours match the COGs' own colour tables
// Definitions as the pipeline's metadata gives them (zones.legend)
export const ZONES: { code: number; label: L; tip: L; rgb: [number, number, number]; future: boolean }[] = [
  { code: 1, label: ['Confirmed', 'Confirmée'], tip: ['Suitable now, inside the range map, with a record within 10 km', "Favorable aujourd'hui, dans l'aire de répartition, avec une mention à moins de 10 km"], rgb: [163, 156, 180], future: false },
  { code: 2, label: ['Expected', 'Attendue'], tip: ['Suitable now, inside the range map, with no record within 10 km', "Favorable aujourd'hui, dans l'aire de répartition, sans mention à moins de 10 km"], rgb: [205, 199, 216], future: false },
  { code: 3, label: ['Range extension', "Extension de l'aire"], tip: ['Suitable now, outside the range map, with a record within 10 km', "Favorable aujourd'hui, hors de l'aire de répartition, avec une mention à moins de 10 km"], rgb: [120, 149, 120], future: false },
  { code: 4, label: ['Potential range', 'Aire potentielle'], tip: ['Suitable now, outside the range map, with no record within 10 km', "Favorable aujourd'hui, hors de l'aire de répartition, sans mention à moins de 10 km"], rgb: [189, 209, 185], future: false },
  { code: 5, label: ['Climate risk', 'Risque climatique'], tip: ['Suitable now but not in 2071–2100, with a record within 10 km', "Favorable aujourd'hui mais pas en 2071–2100, avec une mention à moins de 10 km"], rgb: [216, 154, 134], future: true },
  { code: 6, label: ['Climate watch', 'Veille climatique'], tip: ['Suitable now but not in 2071–2100, with no record within 10 km', "Favorable aujourd'hui mais pas en 2071–2100, sans mention à moins de 10 km"], rgb: [224, 197, 174], future: true },
  { code: 7, label: ['Potential colonization', 'Colonisation potentielle'], tip: ['Suitable only in 2071–2100, with a record within 10 km', 'Favorable seulement en 2071–2100, avec une mention à moins de 10 km'], rgb: [96, 137, 139], future: true },
  { code: 8, label: ['Newly suitable', 'Nouvellement favorable'], tip: ['Suitable only in 2071–2100, with no record within 10 km', 'Favorable seulement en 2071–2100, sans mention à moins de 10 km'], rgb: [177, 210, 209], future: true },
];
export const UNSUITABLE_LABEL: L = ['Unsuitable', 'Non favorable'];

const ZONE_COLORMAP = JSON.stringify(Object.fromEntries(ZONES.map((z) => [z.code, [...z.rgb, 255]])));
export const zoneTileUrl = (slug: string, period: ZonePeriod, set: ZoneSet) =>
  `${TILER_TILES}/tiles/WebMercatorQuad/{z}/{x}/{y}.png?url=${encodeURIComponent(zoneCogUrl(slug, period, set))}&nodata=255&colormap=${encodeURIComponent(ZONE_COLORMAP)}`;

// The zone at a cell's value, or Unsuitable for an empty cell
export const zoneLabel = (v: unknown, lang: 'EN' | 'FR') => {
  const z = ZONES.find((x) => x.code === v);
  return { label: (z?.label ?? UNSUITABLE_LABEL)[lang === 'EN' ? 0 : 1], colour: z ? `rgb(${z.rgb.join(',')})` : '' };
};

// Not every species has zones yet (none of the plants), and the species index does not list them. The species' metadata says which
// cut-offs were made (zones.cut_offs) and at what suitability; null when it has no zones
// area: km² of each zone code in each file, as the pipeline counted them (zones.cut_offs.<set>.area_km2)
// combined: the same with the future file drawn over the present one, if the metadata gives it (area_km2.combined)
// Bump when the metadata gains or changes zone fields, so browsers do not keep an older copy (2026-12-11: area_km2.combined added)
const ZONE_META_VERSION = '2026-12-11-combined';
export type ZonesInfo = { cutOff: Partial<Record<ZoneSet, number>>; area: Partial<Record<ZoneSet, Record<number, number>>>; combined: Partial<Record<ZoneSet, number[]>> };
const known = new Map<string, Promise<ZonesInfo | null>>();
export const zonesInfo = (slug: string) => {
  if (!known.has(slug)) known.set(slug, fetch(`${sdmMetadataUrl(slug)}?v=${ZONE_META_VERSION}`).then((r) => (r.ok ? r.json() : null)).then((m) => {
    const c = m?.zones?.cut_offs;
    if (!c) return null;
    const cutOff: ZonesInfo['cutOff'] = {}, area: ZonesInfo['area'] = {}, combined: ZonesInfo['combined'] = {};
    for (const s of ZONE_SETS) {
      if (typeof c[s]?.cut_off !== 'number') continue;
      cutOff[s] = c[s].cut_off;
      const a: Record<number, number> = {};
      for (const z of ZONES) { const v = c[s].area_km2?.[z.future ? 'future' : 'present']?.[z.label[0]]; if (typeof v === 'number') a[z.code] = v; }
      area[s] = a;
      const cb = c[s].area_km2?.combined;
      if (cb) combined[s] = Array.from({ length: 9 }, (_, code) => { const z = ZONES.find((x) => x.code === code); return (z && cb[z.label[0]]) || 0; });
    }
    return Object.keys(cutOff).length ? { cutOff, area, combined } : null;
  }, () => { known.delete(slug); return null; }));
  return known.get(slug)!;
};
// The set to draw: the one asked for if the species has it, otherwise the one it has
export const setFor = (info: ZonesInfo | null, want: ZoneSet): ZoneSet => (info && info.cutOff[want] === undefined ? ZONE_SETS.find((s) => info.cutOff[s] !== undefined) ?? want : want);

// The legend groups each pair of zones: [EN, FR] name, the lighter zone (no record within 10 km) and the darker one (a record within 10 km)
export const ZONE_GROUPS: { label: L; light: number; dark: number; future: boolean }[] = [
  { label: ['In range', "Dans l'aire"], light: 2, dark: 1, future: false },
  { label: ['Beyond range', "Hors de l'aire"], light: 4, dark: 3, future: false },
  { label: ['Losing suitability', 'Perte de convenance'], light: 6, dark: 5, future: true },
  { label: ['Gaining suitability', 'Gain de convenance'], light: 8, dark: 7, future: true },
];

// Area of each zone (index = code) on the map as drawn: the present file alone, or with the future file over it.
// The metadata gives each file's areas exactly; over a present zone, a future one hides part of it, so 'combined' takes the hidden
// part off. Unless the metadata has the combined areas, which present zone each Climate risk or Climate watch cell hides is
// estimated from small previews of both files (equal-area, about 8 km cells) whose colours are decoded back to zone codes.
// The previews come from the COGs' overviews, which thin each file on its own, so the split can be several points off
const PREVIEW = 1024;
const byColour = new Map(ZONES.map((z) => [z.rgb.join(), z.code]));
const preview = async (slug: string, period: ZonePeriod, set: ZoneSet) => {
  const r = await tilerFetch(`${TITILER_BASE}/preview.png?url=${encodeURIComponent(zoneCogUrl(slug, period, set))}&max_size=${PREVIEW}&nodata=255&resampling=nearest&colormap=${encodeURIComponent(ZONE_COLORMAP)}`);
  if (!r.ok) throw new Error(`zone preview ${r.status}`);
  const img = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data, codes = new Uint8Array(c.width * c.height);
  for (let i = 0; i < codes.length; i++) if (d[i * 4 + 3] === 255) codes[i] = byColour.get(`${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]}`) ?? 0;
  return codes;
};
// estimated: the split of In range and Beyond range under the future zones comes from the previews, not exact counts
export type ZoneAreas = { present: number[]; combined: number[]; estimated: boolean };
const areas = new Map<string, Promise<ZoneAreas | null>>();
export const zoneAreas = (slug: string, set: ZoneSet, info: ZonesInfo) => {
  const k = `${slug}|${set}`;
  if (!areas.has(k)) areas.set(k, (async () => {
    const a = info.area[set];
    if (!a) return null;
    const exact = info.combined[set];
    const present = Array.from({ length: 9 }, (_, c) => (c >= 1 && c <= 4 ? a[c] ?? 0 : 0));
    if (exact) return { present, combined: exact, estimated: false };
    const combined = Array.from({ length: 9 }, (_, c) => a[c] ?? 0);
    const [p, f] = await Promise.all([preview(slug, 'present', set), preview(slug, 'future', set)]);
    if (p.length !== f.length) return null;
    // Under each future zone, the share of its cells over each present zone
    const under: number[][] = Array.from({ length: 9 }, () => new Array(9).fill(0));
    for (let i = 0; i < f.length; i++) if (f[i] && p[i]) under[f[i]][p[i]]++;
    for (const fz of [5, 6]) {
      const n = under[fz].reduce((x, y) => x + y, 0);
      if (n) for (let pz = 1; pz <= 4; pz++) combined[pz] -= (a[fz] ?? 0) * (under[fz][pz] / n);
    }
    for (let pz = 1; pz <= 4; pz++) combined[pz] = Math.max(0, combined[pz]);
    return { present, combined, estimated: true };
  })().catch(() => { areas.delete(k); return null; }));
  return areas.get(k)!;
};
