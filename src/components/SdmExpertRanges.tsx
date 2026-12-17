import React, { useEffect, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { sdmGapUrl, sdmEbarUrl } from '../data/sdmSource';
import { checkbox } from './SdmControls';

// Display only: the zones and the records-inside-range test keep using the IUCN range
type Entry = { gap?: { name?: string; shared?: true; agree?: [number, number] }; ebar?: { scope: 'N' | 'G'; name?: string; low?: true; agree?: [number, number] } };
const GAP = 'gap-range';
const EBAR = 'ebar-range';
export const GAP_LINE = '#B7791F';
export const EBAR_LINE = '#6A4C93';
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
// One outline style for the IUCN, EBAR and GAP ranges, they differ only by colour
export const rangeLinePaint = (color: string) => ({ 'line-color': color, 'line-width': 1.5, 'line-opacity': 0.5 });

let index: Promise<Record<string, Entry>> | undefined;
const loadIndex = () => (index ??= fetch(`${import.meta.env.BASE_URL}sdm-expert-ranges.json`).then((r) => r.json()).catch((e) => { index = undefined; console.warn('Expert range index unavailable', e); return {}; }));

// Called once from the map's load handler, before the CA/US mask goes in, so the outlines sit under it like the IUCN one
export function addExpertLayers(map: maplibregl.Map) {
  map.addSource(GAP, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: GAP, type: 'line', source: GAP, paint: rangeLinePaint(GAP_LINE) });
  map.addSource(EBAR, { type: 'geojson', data: EMPTY });
  map.addLayer({ id: EBAR, type: 'line', source: EBAR, paint: rangeLinePaint(EBAR_LINE) });
}

export function useExpertRanges(mapRef: React.RefObject<maplibregl.Map | null>, slug: string, showGap: boolean, showEbar: boolean) {
  const [entry, setEntry] = useState<Entry>({});
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let live = true;
    const apply = async () => {
      setEntry({});
      (map.getSource(GAP) as maplibregl.GeoJSONSource).setData(EMPTY);
      (map.getSource(EBAR) as maplibregl.GeoJSONSource).setData(EMPTY);
      const e = slug ? (await loadIndex())[slug] : undefined;
      if (!live || !e) return;
      setEntry(e);
      const { fetchLaeaFgb } = await import('../data/sdmRange');
      if (e.gap) fetchLaeaFgb(sdmGapUrl(slug)).then((fc) => { if (live) (map.getSource(GAP) as maplibregl.GeoJSONSource).setData(fc); }).catch((x) => console.warn('GAP range unavailable', x));
      if (e.ebar) fetchLaeaFgb(sdmEbarUrl(slug)).then((fc) => {
        if (!live) return;
        const features = fc.features.filter((f) => ['P', 'X', 'H'].includes(f.properties?.presence)).map((f) => ({ ...f, properties: { ...f.properties, p: f.properties!.presence } }));
        (map.getSource(EBAR) as maplibregl.GeoJSONSource).setData({ ...fc, features });
      }).catch((x) => console.warn('EBAR range unavailable', x));
    };
    if (map.getSource(GAP)) apply(); else map.once('style.load', apply);
    return () => { live = false; map.off('style.load', apply); };
  }, [slug]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer(GAP)) return;
    map.setLayoutProperty(GAP, 'visibility', showGap ? 'visible' : 'none');
    map.setLayoutProperty(EBAR, 'visibility', showEbar ? 'visible' : 'none');
  }, [showGap, showEbar]);
  return { entry };
}

type Props = { lang: string; entry: Entry; showGap: boolean; onToggleGap: () => void; showEbar: boolean; onToggleEbar: () => void };

export function ExpertToggles({ lang, entry, showGap, onToggleGap, showEbar, onToggleEbar }: Props) {
  const t = (a: string, b: string) => (lang === 'EN' ? a : b);
  return <>
    {entry.ebar && checkbox(onToggleEbar, showEbar, t('EBAR range (Canada only)', 'Aire EBAR (Canada seulement)'), { title: t('Expert range outline from NatureServe Canada EBAR', 'Contour de l\'aire d\'expert EBAR de NatureServe Canada') })}
    {entry.gap && checkbox(onToggleGap, showGap, t('USGS GAP range (USA only)', 'Aire USGS GAP (États-Unis seulement)'), { title: t('Expert range outline from USGS GAP 2018, contiguous US', 'Contour de l\'aire d\'expert USGS GAP 2018, États-Unis contigus') })}
  </>;
}

export const swatch = (color: string) => <span className="inline-block w-5 shrink-0 border-t-2 border-solid" style={{ borderColor: color, opacity: 0.5 }} />;

// Listed right under the IUCN (or BirdLife/WCVP) range in the legend, in the same row style
export function ExpertLegend({ lang, entry, showGap, showEbar }: Omit<Props, 'onToggleGap' | 'onToggleEbar'>) {
  const t = (a: string, b: string) => (lang === 'EN' ? a : b);
  const gap = entry.gap && showGap, ebar = entry.ebar && showEbar;
  if (!gap && !ebar) return null;
  return <>
    {ebar && <div className="flex items-center gap-2 mt-1 text-xs" title={t(`NatureServe Canada EBAR${entry.ebar!.low ? '; low-confidence map (NatureServe rating)' : ''}`, `EBAR de NatureServe Canada${entry.ebar!.low ? '; carte à faible confiance (cote NatureServe)' : ''}`)}>
      {swatch(EBAR_LINE)}<span>{t('EBAR range (Canada only)', 'Aire EBAR (Canada seulement)')}</span>
    </div>}
    {gap && <div className="flex items-center gap-2 mt-1 text-xs" title={t(`USGS GAP 2018, contiguous US; elsewhere not mapped, not absent${entry.gap!.name ? `; mapped as ${entry.gap!.name}` : ''}`, `USGS GAP 2018, États-Unis contigus; ailleurs non cartographié, pas absent${entry.gap!.name ? `; cartographié sous ${entry.gap!.name}` : ''}`)}>
      {swatch(GAP_LINE)}<span>{t('USGS GAP range (USA only)', 'Aire USGS GAP (États-Unis seulement)')}</span>
    </div>}
  </>;
}
