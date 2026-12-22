import React, { useEffect, useMemo, useRef, useState } from 'react';
import type maplibregl from 'maplibre-gl';
import { Download, Square, Search, Upload, X, Info, Copy, Check, Maximize2, Minimize2, ArrowUpToLine } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { classLabel, cropUrl, LAYERS, LayerDef, Meta, Variant, RAMP, tileUrl, pointValue, metaOf, withRange, allUrls, citation, ZENODO_DOI, sameSize } from '../data/usefulLayers';
import { zip } from '../lib/zip';
import { CropError, MAX_PIXELS, cropTiff } from '../lib/cropTiff';
import { areaFromGeoJson, kmlToGeoJson, zipHasShp } from '../lib/area';
import SwipeCompare from './SwipeCompare';
import UsefulLayersMap, { Area, Shown, areaBounds } from './UsefulLayersMap';

type Active = { id: string; variant: string; opacity: number; outline?: boolean; official?: boolean };
type Pick = { lng: number; lat: number; values: Record<string, string> };
const byId = Object.fromEntries(LAYERS.map((d) => [d.id, d]));
const variantOf = (d: LayerDef, key: string) => d.variants.find((x) => x.key === key) ?? d.variants[0];
const num = (x: number, lang: 0 | 1, o: Intl.NumberFormatOptions) => x.toLocaleString(lang ? 'fr-CA' : 'en-CA', o);
const fmt = (x: number, lang: 0 | 1) => (Math.abs(x) >= 100 ? num(x, lang, { maximumFractionDigits: 0 }) : !x || Math.abs(x) >= 0.01 ? num(x, lang, { maximumSignificantDigits: 3 }) : num(x, lang, { notation: 'scientific', maximumSignificantDigits: 3 }));

// Active layers travel in the link (#useful-layers?on=richness.birds,kba), newest on top
// Links from when a layer had one variant name only the layer; keep them on that variant
const BARE: Record<string, string> = { footprint: 'footprint' };
const readOn = (): Active[] => {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? ''), on = params.get('on');
  // Endemism (all vertebrates) is the layer a fresh visit opens on
  const list = (on ?? 'endemism.vertebrate').split(',').map((s) => s.split('.')).filter(([id], i, all) => byId[id] && all.findIndex(([j]) => j === id) === i);
  return list.map(([id, key]) => ({ id, variant: variantOf(byId[id], key ?? BARE[id]).key, opacity: 0.9, official: id === 'ecoregions' && params.get('nef') === '1' }));
};

function Legend({ def, variant, meta, lang }: { def: LayerDef; variant: Variant; meta?: Meta; lang: 0 | 1 }) {
  if (def.kind === 'classes') {
    // Data-driven ecoregion clusters share names; one swatch per name
    const seen = new Map<string, string>();
    (meta?.classes ?? []).forEach((c) => { if (!seen.has(c.label)) seen.set(c.label, c.color); });
    const scrolls = seen.size > 2;
    // A scrolling list needs a tab stop so keyboard users can scroll it
    return (
      <ul tabIndex={scrolls ? 0 : undefined} aria-label={scrolls ? `${def.name[lang]}${lang ? ' : légende' : ': legend'}` : undefined}
        className={`text-xs text-gray-600 grid gap-x-3 gap-y-1 ${scrolls ? 'grid-cols-2 max-h-36 overflow-y-auto pr-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-700' : ''}`}>
        {[...seen].map(([label, color]) => <li key={label} className="flex items-start gap-1.5 min-w-0"><span className="w-3 h-3 mt-px rounded-sm shrink-0" style={{ background: color }} /><span className="leading-tight">{classLabel(label, lang)}</span></li>)}
      </ul>
    );
  }
  const r = variant.range;
  return (
    <div className="text-xs text-gray-600">
      <div className="h-2.5 rounded-sm" style={{ background: `linear-gradient(to right, ${RAMP.join(',')})` }} />
      <div className="flex justify-between gap-2 mt-0.5 tabular-nums"><span className="shrink-0 whitespace-nowrap">{r ? fmt(r[0], lang) : ''}</span><span className="min-w-0 text-center text-gray-500">{def.unit?.[lang].replace(/ (?=\S+$)/, '\u00a0')}</span><span className="shrink-0 whitespace-nowrap">{r ? fmt(r[1], lang) : ''}</span></div>
    </div>
  );
}

// Cookieless download counts on goatcounter.com; a no-op when the script is blocked
const count = (what: string) => (window as { goatcounter?: { count: (o: object) => void } }).goatcounter?.count({ path: `download/${what}`, event: true });

export default function UsefulLayersView() {
  const { lang: L } = useLanguage();
  const lang: 0 | 1 = L === 'FR' ? 1 : 0;
  const t = (en: string, fr: string) => (lang ? fr : en);
  const [active, setActive] = useState<Active[]>(readOn);
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [areaName, setAreaName] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  // The zip lands seconds after the click, when browsers may block a scripted save, so a real link stays as the fallback
  const [zipLink, setZipLink] = useState<{ url: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [bulkStatus, setBulkStatus] = useState('');
  const [zipping, setZipping] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [cmp, setCmp] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('cmp') === '1');
  const [split, setSplit] = useState(50);
  // On phones the panel sits below the map; bring the map back on screen when an action needs it
  const showMap = () => mapRef.current?.getContainer().scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const mapRef = useRef<maplibregl.Map | null>(null);

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}viewers/layers/layers.json`).then((r) => r.json()).then(setMeta).catch(() => setMeta({}));
  }, []);
  useEffect(() => {
    const [path, q] = window.location.hash.split('?');
    const params = new URLSearchParams(q ?? '');
    params.set('on', active.map((a) => (byId[a.id].variants.length > 1 ? `${a.id}.${a.variant}` : a.id)).join(','));
    if (cmp) params.set('cmp', '1'); else params.delete('cmp');
    // The official outlines survive a reload and travel in the link
    if (active.some((a) => a.id === 'ecoregions' && a.official)) params.set('nef', '1'); else params.delete('nef');
    history.replaceState(null, '', `${path}?${params.toString().replace(/%2C/g, ',')}`);
  }, [active, cmp]);

  const resolved = useMemo(() => active.map((a) => {
    const def = byId[a.id];
    const m = metaOf(meta, def, variantOf(def, a.variant));
    return { a, def, m, variant: withRange(variantOf(def, a.variant), m) };
  }), [active, meta]);
  // Continuous layers wait for their stretch, class layers for their colours
  const kbaOutline = active.some((a) => a.id === 'kba' && a.outline);
  // The official NEF outlines follow the data-driven layer's level
  const official = active.find((a) => a.id === 'ecoregions' && a.official)?.variant ?? null;
  const shown: Shown[] = resolved.filter(({ a }) => !a.outline).filter(({ def, variant, m }) => (def.kind === 'classes' ? m?.classes : variant.range))
    .map(({ a, def, variant, m }) => ({ id: a.id, tiles: tileUrl(def, variant, m?.classes), opacity: a.opacity }));

  // Compare needs two drawn layers; the top one moves to the swipe map so the main map holds the rest
  const comparing = cmp && shown.length > 1;
  // Otherwise cmp=1 lingers and a later second layer opens a swipe nobody asked for
  useEffect(() => { if (active.length < 2) setCmp(false); }, [active.length]);
  const toggle = (id: string) => setActive((cur) => (cur.some((a) => a.id === id) ? cur.filter((a) => a.id !== id) : [{ id, variant: byId[id].variants[0].key, opacity: 0.9 }, ...cur]));
  const raise = (id: string) => setActive((cur) => [...cur.filter((a) => a.id === id), ...cur.filter((a) => a.id !== id)]);
  const update = (id: string, patch: Partial<Active>) => setActive((cur) => cur.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const onPick = ({ lng, lat }: maplibregl.LngLat) => setPick({ lng, lat, values: {} });
  // Read every active layer at the picked point, again whenever the layers, their variants or the language change
  const pickKey = pick && `${pick.lng},${pick.lat}|${resolved.map((r) => `${r.def.id}.${r.variant.key}`).join()}|${lang}`;
  useEffect(() => {
    if (!pick) return;
    const { lng, lat } = pick;
    let live = true;
    setPick((p) => p && { ...p, values: {} });
    Promise.all(resolved.map(async ({ def, variant, m }) => {
      try {
        const x = await pointValue(variant, lng, lat, m?.classes);
        if (x === null || x < -1e30) return [def.id, '—'];
        if (def.kind === 'classes') return [def.id, classLabel(m?.classes?.find((c) => c.value === x)?.label ?? '—', lang)];
        return [def.id, fmt(x, lang)];
      } catch { return [def.id, t('unavailable', 'indisponible')]; } // network failure, not no-data (outside a layer the tile is missing or masked)
    })).then((v) => { if (live) setPick((p) => p && { ...p, values: Object.fromEntries(v) }); });
    return () => { live = false; };
  }, [pickKey]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setDrawing(false); setPick(null); setExpanded(false); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  const findPlace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setStatus(t('Searching…', 'Recherche…'));
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1&countrycodes=ca&polygon_geojson=1&polygon_threshold=0.005&accept-language=${lang ? 'fr' : 'en'}`);
      const [hit] = await r.json();
      if (!hit) { setStatus(t('No place found in Canada.', 'Aucun lieu trouvé au Canada.')); return; }
      const geom = hit.geojson?.type === 'Polygon' || hit.geojson?.type === 'MultiPolygon' ? hit.geojson
        : (() => { const [s, n, w, e2] = hit.boundingbox.map(Number); return { type: 'Polygon', coordinates: [[[w, s], [e2, s], [e2, n], [w, n], [w, s]]] }; })();
      const f: Area = { type: 'Feature', properties: {}, geometry: geom };
      setArea(f); setAreaName(hit.display_name.split(',')[0]); setStatus('');
      showMap();
      mapRef.current?.fitBounds(areaBounds(f), { padding: 60, duration: 800 });
    } catch { setStatus(t('Place search failed. Try again or draw a box.', 'La recherche a échoué. Réessayez ou tracez un rectangle.')); }
  };

  const loadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = [...(e.target.files ?? [])];
    e.target.value = '';
    // A shapefile can also come unzipped: its .shp picked together with the .dbf, .prj and .cpg beside it
    const part = (ext: string) => picked.find((f) => f.name.toLowerCase().endsWith(ext));
    const file = part('.shp') ?? picked[0];
    if (!file) return;
    let parts: { shp?: ArrayBuffer; prj?: ArrayBuffer } | null = null;
    try {
      // A shapefile is read and reprojected to longitude/latitude from its .prj; loaded only when one is picked
      const buf = /\.zip$/i.test(file.name) ? await file.arrayBuffer() : null;
      if (buf && !zipHasShp(new Uint8Array(buf))) throw new Error('no-shp');
      parts = /\.shp$/i.test(file.name) ? Object.fromEntries(await Promise.all((['shp', 'dbf', 'prj', 'cpg'] as const).flatMap((k) => { const f = part(`.${k}`); return f ? [f.arrayBuffer().then((b) => [k, b] as const)] : []; }))) : null;
      const text = buf || parts
        ? JSON.stringify([await (await import('shpjs')).default(buf ?? (parts as { shp: ArrayBuffer }))].flat().reduce<GeoJSON.FeatureCollection>((a, c) => ({ ...a, features: [...a.features, ...c.features] }), { type: 'FeatureCollection', features: [] }))
        : /\.kml$/i.test(file.name) ? kmlToGeoJson(await file.text()) : await file.text();
      const { area: f, name } = areaFromGeoJson(text);
      setArea(f); setAreaName(name || file.name.replace(/\.[^.]+$/, '')); setDrawing(false); setStatus('');
      showMap();
      mapRef.current?.fitBounds(areaBounds(f), { padding: 60, duration: 800 });
    } catch (err) {
      const why = (err as Error).message;
      setStatus(why === 'not-lonlat' && parts && !parts.prj ? t('Select the .prj file together with the .shp: without it the shapefile’s projection is unknown.', 'Sélectionnez le fichier .prj avec le .shp : sans lui, la projection du shapefile est inconnue.')
        : why === 'not-lonlat' ? t('The file is not in longitude/latitude (EPSG:4326). Reproject it and try again.', 'Le fichier n’est pas en longitude/latitude (EPSG:4326). Reprojetez-le et réessayez.')
        : why === 'no-polygon' ? t('The file has no polygon.', 'Le fichier ne contient aucun polygone.')
        : t('The file could not be read. Use GeoJSON, KML or a shapefile (zipped, or its .shp, .dbf and .prj picked together).', 'Le fichier n’a pas pu être lu. Utilisez un GeoJSON, un KML ou un shapefile (zippé, ou ses fichiers .shp, .dbf et .prj sélectionnés ensemble).'));
    }
  };

  const save = (blob: Blob, name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const cropAll = async () => {
    if (!area || busy) return;
    setBusy(true); setStatus(t('Preparing…', 'Préparation…'));
    if (zipLink) { URL.revokeObjectURL(zipLink.url); setZipLink(null); }
    try { await cropAllBody(); }
    // A tab opened before a deploy asks for chunk names that no longer exist (Chrome, Firefox, Safari wording); anything else, likely memory, is not fixed by a reload
    catch (e) { setStatus(/dynamically imported|module script/i.test(String(e)) ? t('The site was updated since this page opened. Reload the page and try again.', 'Le site a été mis à jour depuis l’ouverture de cette page. Rechargez la page et réessayez.') : t('Could not build the download. Try a smaller area or fewer layers.', 'Impossible de préparer le téléchargement. Essayez une zone plus petite ou moins de couches.')); }
    finally { setBusy(false); }
  };
  const cropAllBody = async () => {
    if (!area) return;
    count('area');
    const slug = (areaName || 'area').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const files: { name: string; data: Uint8Array }[] = [];
    // Loaded on first crop: the reader and its decoders are only needed here
    const { fromUrl } = await import('geotiff');
    let served = 0;
    for (const [i, { def, variant }] of resolved.entries()) {
      setStatus(`${t('Cropping', 'Découpage')} ${i + 1}/${resolved.length}: ${def.name[lang]}…`);
      try {
        const name = `${def.id}${def.variants.length > 1 ? `_${variant.key}` : ''}_${slug}.tif`;
        // A bucket whose CORS rules omit this site fails the open; titiler then crops server side
        const tiff = await fromUrl(variant.url).catch(() => null);
        if (tiff) files.push({ name, data: await cropTiff(tiff, area) });
        else {
          const r = await fetch(cropUrl(variant), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(area) });
          if (!r.ok) throw new Error(String(r.status));
          files.push({ name, data: new Uint8Array(await r.arrayBuffer()) });
          served++;
        }
      } catch (e) {
        const n = e instanceof CropError && e.reason === 'too-big' ? Math.round(e.pixels / 1e6) : 0;
        setStatus(e instanceof CropError && e.reason === 'outside' ? t(`${def.name[0]} does not cover this area.`, `${def.name[1]} ne couvre pas cette zone.`)
          : n ? t(`${def.name[0]} is ${n} million cells here, over the ${MAX_PIXELS / 1e6} million limit. Pick a smaller area or download the full file.`, `${def.name[1]} compte ici ${n} millions de cellules, au-delà de la limite de ${MAX_PIXELS / 1e6} millions. Choisissez une zone plus petite ou téléchargez le fichier complet.`)
          : t(`Could not read ${def.name[0]}. Try again or download the full file.`, `Impossible de lire ${def.name[1]}. Réessayez ou téléchargez le fichier complet.`));
        return;
      }
    }
    setStatus(t('Compressing…', 'Compression…'));
    files.push({ name: 'README.txt', data: new TextEncoder().encode(citation(resolved.map((r) => r.def))) });
    const out = { url: URL.createObjectURL(await zip(files)), name: `openbiodiversity-layers_${slug}.zip` };
    const a = document.createElement('a'); a.href = out.url; a.download = out.name; a.click();
    setZipLink(out);
    setStatus(served ? t('Done. Some layers were cropped by the map server and may be resampled; the full files hold the original values.', 'Terminé. Certaines couches ont été découpées par le serveur et peuvent être rééchantillonnées; les fichiers complets gardent les valeurs d’origine.')
      : t('Done. GeoTIFFs with the original values, each on its source grid.', 'Terminé. GeoTIFF aux valeurs d’origine, chacun sur sa grille source.'));
  };
  const size = (mb: number) => mb >= 1000 ? `${(mb / 1000).toLocaleString(lang ? 'fr-CA' : 'en-CA', { maximumFractionDigits: 1 })} ${lang ? 'Go' : 'GB'}`
    : mb < 1 ? `${Math.round(mb * 1000)} ${lang ? 'Ko' : 'KB'}` : `${mb.toLocaleString(lang ? 'fr-CA' : 'en-CA', { maximumFractionDigits: 1 })} ${lang ? 'Mo' : 'MB'}`;
  const ZIP_MAX_MB = 500;
  const rows = LAYERS.map((def) => ({ def, mb: def.variants.reduce((s, v) => s + v.mb, 0) }));
  const totalMb = rows.reduce((s, r) => s + r.mb, 0);
  const canFolder = 'showDirectoryPicker' in window;
  // Streams each file into a folder the user picks, so size is not bound by memory. A file already there at full size is skipped, so a second click resumes.
  const saveToFolder = async (defs: LayerDef[]) => {
    let dir: FileSystemDirectoryHandle;
    try { dir = await (window as unknown as { showDirectoryPicker: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: 'readwrite' }); } catch { return; }
    setZipping(true);
    count(defs.length > 1 ? 'folder/all' : `folder/${defs[0].id}`);
    const files = defs.flatMap((d) => d.variants.map((v) => ({ name: `${d.id}_${v.key}.tif`, label: `${d.name[lang]}, ${v.name[lang]}`, url: v.url })));
    try {
      for (const [i, f] of files.entries()) {
        setBulkStatus(`${t('Downloading', 'Téléchargement')} ${i + 1}/${files.length}: ${f.label}…`);
        const r = await fetch(f.url);
        if (!r.ok || !r.body) throw new Error(String(r.status));
        const h = await dir.getFileHandle(f.name, { create: true });
        if (sameSize((await h.getFile()).size, r.headers.get('content-length'))) { await r.body.cancel(); continue; }
        await r.body.pipeTo(await h.createWritable());
      }
      const w = await (await dir.getFileHandle('README.txt', { create: true })).createWritable();
      await w.write(citation(defs));
      await w.close();
      setBulkStatus(t('Done. The maps and a README are in the folder.', 'Terminé. Les cartes et un README sont dans le dossier.'));
    } catch {
      setBulkStatus(t('The download stopped. Click again and pick the same folder to continue where it left off.', 'Le téléchargement s’est arrêté. Cliquez de nouveau et choisissez le même dossier pour reprendre.'));
    } finally { setZipping(false); }
  };
  const zipLayer = async (def: LayerDef) => {
    setZipping(true);
    count(`zip/${def.id}`);
    try { await fetchZip(def); } finally { setZipping(false); }
  };
  const fetchZip = async (def: LayerDef) => {
    const files: { name: string; data: Uint8Array }[] = [];
    try {
      for (const [i, v] of def.variants.entries()) {
        setBulkStatus(`${t('Downloading', 'Téléchargement')} ${i + 1}/${def.variants.length}: ${v.name[lang]}…`);
        const r = await fetch(v.url);
        if (!r.ok) throw new Error(String(r.status));
        files.push({ name: `${def.id}_${v.key}.tif`, data: new Uint8Array(await r.arrayBuffer()) });
      }
      setBulkStatus(t('Compressing…', 'Compression…'));
      files.push({ name: 'README.txt', data: new TextEncoder().encode(citation([def])) });
      save(await zip(files), `openbiodiversity-${def.id}.zip`);
      setBulkStatus(t('Done.', 'Terminé.'));
    } catch {
      setBulkStatus(t(`Could not fetch ${def.name[0]}. Use the file list below instead.`, `Impossible de récupérer ${def.name[1]}. Utilisez plutôt la liste des fichiers ci-dessous.`));
    }
  };
  const wget = 'wget -i openbiodiversity-useful-layers.txt';
  const bulk = () => { count('list'); save(new Blob([allUrls().join('\n') + '\n'], { type: 'text/plain' }), 'openbiodiversity-useful-layers.txt'); };
  const copy = () => { count('wget'); return navigator.clipboard?.writeText(wget).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); };

  const panel = (
    <div className="flex flex-col gap-3 p-3 text-wood-900">
      <div>
        <h1 className="font-display font-semibold text-lg leading-tight">{t('10 useful layers for conservation', '10 couches utiles pour la conservation')}</h1>
        <p className="text-xs text-gray-500 mt-1 leading-relaxed">{t('Turn layers on to stack them; the newest sits on top, or press Top to raise one. Click the map, or press Enter on it, to read every active layer at that point.', 'Activez des couches pour les superposer; la plus récente est au-dessus, ou appuyez sur Dessus pour en remonter une. Cliquez sur la carte, ou appuyez sur Entrée dessus, pour lire chaque couche active à cet endroit.')}</p>
        <details className="mt-1.5 text-xs text-gray-500">
          <summary className="cursor-pointer text-[#4b4759] font-medium">{t('About these layers', 'À propos de ces couches')}</summary>
          <p className="mt-1 leading-relaxed">{t("Key layers to inform conservation planning and guide land use decisions. These layers were identified with the aim of providing useful and transparent data, accessible and applicable Canada-wide. They do not stand to replace local knowledge or detailed regional datasets, but rather to provide a groundwork from which more specific assessments can take shape.", "Couches clés pour éclairer la planification de la conservation et guider les décisions d'utilisation du territoire. Ces couches ont été identifiées dans le but de fournir des données utiles et transparentes, accessibles et applicables à l'échelle du Canada. Elles ne visent pas à remplacer les connaissances locales ou les ensembles de données régionaux détaillés, mais plutôt à fournir une base à partir de laquelle des évaluations plus spécifiques peuvent prendre forme.")}</p>
        </details>
      </div>
      {shown.length > 0 && (
        <button onClick={() => setCmp(!cmp)} aria-pressed={comparing} disabled={shown.length < 2} title={shown.length < 2 ? t('Turn on two layers to compare', 'Activez deux couches pour comparer') : undefined} className={`disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border ${cmp ? 'bg-[#4b4759] text-white border-[#4b4759]' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>{t('Compare', 'Comparer')}</button>
      )}
      <ul className="rounded-xl border border-gray-200 divide-y divide-gray-200/70">
        {LAYERS.map((def, i) => {
          const r = resolved.find((x) => x.def.id === def.id);
          const on = !!r;
          return (
            <li key={def.id} className={`first:rounded-t-xl last:rounded-b-xl transition-colors ${on ? 'bg-white' : 'bg-white/50 hover:bg-white'}`}>
              <div className="flex items-center gap-2 px-2.5">
                <button role="switch" aria-checked={on} onClick={() => toggle(def.id)} className={`relative w-8 h-[18px] rounded-full shrink-0 transition-colors before:content-[''] before:absolute before:-inset-y-[3px] before:inset-x-0 ${on ? 'bg-[#4b4759]' : 'bg-gray-300'}`}>
                  <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white shadow transition-all ${on ? 'left-[16px]' : 'left-[2px]'}`} />
                  <span className="sr-only">{def.name[lang]}</span>
                </button>
                <button tabIndex={-1} onClick={() => toggle(def.id)} className="flex-1 min-w-0 py-[9px] text-left text-sm leading-tight">
                  <span className="text-gray-500 tabular-nums text-xs mr-1.5">{String(i + 1).padStart(2, '0')}</span>{def.name[lang]}
                </button>
                <button onClick={() => setInfo(info === def.id ? null : def.id)} aria-label={`${t('About this layer', 'À propos de cette couche')}: ${def.name[lang]}`} aria-expanded={info === def.id} className="p-1.5 rounded-md text-gray-500 hover:text-wood-900 hover:bg-gray-100"><Info className="w-3.5 h-3.5" /></button>
              </div>
              {info === def.id && <p className="px-2.5 pb-2 -mt-1 text-xs leading-relaxed text-gray-500">{def.desc[lang]} <span className="text-gray-500">{def.source[0].includes(';') ? t('Sources: ', 'Sources : ') : t('Source: ', 'Source : ')}{def.source[lang].split(/(https?:\/\/[^\s,;]*[^\s,;.])/).map((s, j) => j % 2 ? <a key={j} href={s} target="_blank" rel="noopener noreferrer" className="font-medium text-[#4b4759] underline underline-offset-2 hover:text-wood-900">{s.replace('https://doi.org/', 'doi:')}<span className="sr-only">{t(' (opens in a new tab)', ' (s’ouvre dans un nouvel onglet)')}</span></a> : s)}.</span></p>}
              {r && (
                <div className="px-2.5 pb-2.5 space-y-2">
                  {def.variants.length > 1 && (
                    <select value={r.a.variant} onChange={(e) => update(def.id, { variant: e.target.value })} aria-label={def.variantLabel?.[lang]}
                      className="w-full text-xs bg-white border border-gray-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-[#4b4759]">
                      {def.variants.map((x) => <option key={x.key} value={x.key}>{x.name[lang]}</option>)}
                    </select>
                  )}
                  <Legend def={def} variant={r.variant} meta={r.m} lang={lang} />
                  {r.m?.kba && def.kind === 'continuous' && (
                    <details className="text-xs text-gray-500 leading-snug">
                      <summary className="cursor-pointer">{t('Top 5% cells hold', 'Les 5 % de cellules les plus élevées ont')} <b className="text-wood-900">{num(r.m.kba.top5.ratio, lang, {})}×</b> {t('the KBA share expected', 'la part de ZCB attendue')} <span className="text-gray-500 whitespace-nowrap">(p = {num(r.m.kba.top5.p, lang, {})})</span></summary>
                      <p className="pt-1">{t(`Of the 5% of cells with the highest values, ${num(r.m.kba.top5.ratio, lang, {})} times as many fall in Key Biodiversity Areas as chance would put there. p is how often shifting the KBA map to random positions gives a ratio this high. It shows overlap, not cause: KBAs were partly chosen from similar species data.`, `Parmi les 5 % de cellules aux valeurs les plus élevées, ${num(r.m.kba.top5.ratio, lang, {})} fois plus tombent dans des zones clés pour la biodiversité que le hasard ne le prévoit. p indique à quelle fréquence déplacer la carte des ZCB au hasard donne un rapport aussi élevé. Cela montre un chevauchement, pas une cause : les ZCB ont été choisies en partie à partir de données d’espèces semblables.`)}</p>
                    </details>
                  )}
                  {def.id === 'ecoregions' && (
                    <div className="flex items-start gap-2 text-xs text-gray-600">
                      <input id="nef-outlines" type="checkbox" checked={!!r.a.official} onChange={(e) => update('ecoregions', { official: e.target.checked })} className="mt-0.5 accent-[#4b4759]" />
                      <span className="leading-snug">
                        <label htmlFor="nef-outlines">{t(`Official ${r.variant.name[0].toLowerCase()} outlines, to compare`, `Contours officiels des ${r.variant.name[1].toLowerCase()}, pour comparer`)}</label>
                        {' · '}
                        {/* The official dataset on the Open Government Portal, in the page's language */}
                        <a href={`https://open.canada.ca/data/${lang ? 'fr' : 'en'}/dataset/ade80d26-61f5-439e-8966-73b352811fe6`} target="_blank" rel="noopener noreferrer" className="font-medium text-[#4b4759] underline underline-offset-2 hover:text-wood-900">{t('National Ecological Framework v2.2 (NatureServe updated version soon)', 'Cadre écologique national v2.2 (Une version mise à jour de NatureServe sera bientôt disponible)')}<span className="sr-only">{t(' (opens in a new tab)', ' (s’ouvre dans un nouvel onglet)')}</span></a>
                      </span>
                    </div>
                  )}
                  {def.id === 'kba' && (
                    <label className="flex items-center gap-2 text-xs text-gray-600">
                      <input type="checkbox" checked={!!r.a.outline} onChange={(e) => update('kba', { outline: e.target.checked })} className="accent-[#4b4759]" />
                      {t('Outlines only, over all layers (approximate, traced from the 300 m raster)', 'Contours seulement, par-dessus les couches (approximatifs, tracés depuis la trame de 300 m)')}
                    </label>
                  )}
                  <div className="flex items-center gap-2">
                    <label className="flex-1 min-w-0 flex items-center gap-2 text-xs text-gray-500">{t('Opacity', 'Opacité')}
                      <input type="range" aria-label={`${t('Opacity', 'Opacité')}: ${def.name[lang]}`} aria-valuetext={`${Math.round(r.a.opacity * 100)} %`} min={0.1} max={1} step={0.05} value={r.a.opacity} onChange={(e) => update(def.id, { opacity: +e.target.value })} className="flex-1 min-w-0 accent-[#4b4759]" />
                    </label>
                    {shown.length > 1 && shown[0].id !== def.id && shown.some((x) => x.id === def.id) && (
                      <button onClick={() => raise(def.id)} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 py-1 -my-1 text-xs font-medium text-[#4b4759] hover:underline" aria-label={`${t('Bring to top', 'Mettre au-dessus')}: ${def.name[lang]}`}><ArrowUpToLine className="w-3 h-3" />{t('Top', 'Dessus')}</button>
                    )}
                    <a href={r.variant.url} download onClick={() => count(`file/${def.id}/${r.variant.key}`)} className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 py-1 -my-1 text-xs font-medium text-[#4b4759] hover:underline" title={t('Full GeoTIFF for Canada', 'GeoTIFF complet pour le Canada')} aria-label={`${t('Download', 'Télécharger')} ${def.name[lang]}${def.variants.length > 1 ? ` · ${r.variant.name[lang]}` : ''}, ${size(r.variant.mb)}`}>
                      <Download className="w-3 h-3" />{size(r.variant.mb)}
                    </a>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <details className="rounded-xl border border-gray-200 bg-white p-3 space-y-2.5">
        <summary className="cursor-pointer"><h2 className="inline text-sm font-semibold">{t('Download an area', 'Télécharger une zone')}</h2></summary>
        <p className="text-xs text-gray-500 leading-snug">{t('Crop every active layer to a place, a box you draw or your own polygon, as GeoTIFFs on the source grid. Polygons: GeoJSON, KML or a shapefile, zipped or as its .shp, .dbf and .prj selected together.', 'Découpez chaque couche active selon un lieu, un rectangle tracé ou votre propre polygone, en GeoTIFF sur la grille source. Polygones : GeoJSON, KML ou shapefile, zippé ou en sélectionnant ensemble ses fichiers .shp, .dbf et .prj.')}</p>
        <form onSubmit={findPlace} className="relative">
          <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Park, region, province…', 'Parc, région, province…')} aria-label={t('Find a place', 'Trouver un lieu')}
            className="placeholder:text-gray-500 w-full border border-gray-200 rounded-lg pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[#4b4759]" />
        </form>
        <div className="flex gap-2">
          <button onClick={() => { if (!drawing) showMap(); setDrawing(!drawing); }} aria-pressed={drawing} className={`flex-1 inline-flex items-center justify-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border ${drawing ? 'bg-[#4b4759] text-white border-[#4b4759]' : 'border-gray-200 hover:bg-gray-50'}`}>
            <Square className="w-3.5 h-3.5" />{drawing ? t('Drag on the map…', 'Glissez sur la carte…') : t('Draw a box', 'Rectangle')}
          </button>
          <label className="relative flex-1 inline-flex items-center justify-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50 cursor-pointer focus-within:ring-2 focus-within:ring-[#4b4759]">
            <Upload className="w-3.5 h-3.5" />{t('Polygon', 'Polygone')}
            <input type="file" multiple accept=".geojson,.json,.kml,.zip,.shp,.dbf,.prj,.shx,.cpg,application/vnd.google-earth.kml+xml,application/geo+json,application/json,application/zip" onChange={loadFile} className="sr-only" aria-label={t('Upload a polygon (GeoJSON, KML, or shapefile zipped or as .shp, .dbf and .prj)', 'Importer un polygone (GeoJSON, KML, ou shapefile zippé ou en .shp, .dbf et .prj)')} />
          </label>
          {area && <button onClick={() => { setArea(null); setAreaName(''); setStatus(''); }} className="inline-flex items-center gap-1 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50"><X className="w-3.5 h-3.5" />{t('Clear', 'Effacer')}</button>}
        </div>
        {area && (
          <button onClick={cropAll} disabled={!resolved.length || busy} aria-busy={busy} className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg px-2 py-2 bg-[#35363b] text-white hover:bg-black disabled:opacity-40">
            <Download className="w-3.5 h-3.5 shrink-0" /><span className="min-w-0 [overflow-wrap:anywhere]">{t(`Download ${resolved.length} layer${resolved.length === 1 ? '' : 's'} for ${areaName || 'this box'}`, `Télécharger ${resolved.length} couche${resolved.length === 1 ? '' : 's'} pour ${areaName || 'ce rectangle'}`)}</span>
          </button>
        )}
        <p role="status" className="text-xs text-gray-600 empty:!mt-0">{status}{status && zipLink && !busy && <> <a href={zipLink.url} download={zipLink.name} className="underline font-medium text-gray-900">{t('Save the zip', 'Enregistrer le zip')}</a></>}</p>
        <p className="text-xs text-gray-500 leading-snug">{t(`Cells keep their original values when the file can be read directly, up to ${MAX_PIXELS / 1e6} million per layer; otherwise the map server crops it and the result says so. Place search by OpenStreetMap Nominatim.`, `Les cellules gardent leurs valeurs d’origine quand le fichier peut être lu directement, jusqu’à ${MAX_PIXELS / 1e6} millions par couche; sinon le serveur de cartes le découpe et le résultat l’indique. Recherche de lieux : OpenStreetMap Nominatim.`)}</p>
      </details>

      <details className="rounded-xl border border-gray-200 bg-white p-3 space-y-2">
        <summary className="cursor-pointer"><h2 className="inline text-sm font-semibold">{t('Download layers', 'Télécharger les couches')}</h2></summary>
        {canFolder
          ? <button onClick={() => saveToFolder(LAYERS)} disabled={zipping} className="w-full inline-flex items-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-wait text-left font-medium"><Download className="w-3.5 h-3.5 shrink-0" /><span className="flex-1 min-w-0">{t('All layers', 'Toutes les couches')}</span><span className="shrink-0 text-gray-500">{size(totalMb)}</span></button>
          : <p className="text-xs text-gray-600 leading-snug">{t(`All layers (${size(totalMb)}): use Chrome or Edge, or the file list below.`, `Toutes les couches (${size(totalMb)}) : utilisez Chrome ou Edge, ou la liste des fichiers ci-dessous.`)}</p>}
        {rows.map(({ def, mb }) => {
          const label = <><Download className="w-3.5 h-3.5 shrink-0" /><span className="flex-1 min-w-0">{def.name[lang]}</span><span className="shrink-0 text-gray-500">{size(mb)}</span></>;
          if (def.variants.length === 1) return <a key={def.id} href={def.variants[0].url} download onClick={() => count(`file/${def.id}/${def.variants[0].key}`)} className="w-full inline-flex items-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-wait text-left">{label}</a>;
          // too big to zip in memory and no folder picker: list the maps as links
          if (mb > ZIP_MAX_MB && !canFolder) return (
            <details key={def.id} className="text-xs rounded-lg border border-gray-200">
              <summary className="flex items-center gap-1.5 px-2 py-1.5 cursor-pointer hover:bg-gray-50">{label}</summary>
              <ul className="px-2 pb-1.5 space-y-1">{def.variants.map((v) => <li key={v.key}><a href={v.url} download onClick={() => count(`file/${def.id}/${v.key}`)} className="font-medium text-[#4b4759] underline underline-offset-2 hover:text-wood-900">{v.name[lang]}</a> · {size(v.mb)}</li>)}</ul>
            </details>
          );
          return <button key={def.id} onClick={() => mb > ZIP_MAX_MB ? saveToFolder([def]) : zipLayer(def)} disabled={zipping} className="w-full inline-flex items-center gap-1.5 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-wait text-left">{label}</button>;
        })}
        <p role="status" className="text-xs text-gray-600 empty:!mt-0">{bulkStatus}</p>
        <p className="text-xs text-gray-500 leading-snug">{t('Please cite openbiodiversity.ca and each layer\'s original source. Downloads include a README with the sources.', 'Veuillez citer openbiodiversity.ca et la source originale de chaque couche. Les téléchargements incluent un README avec les sources.')}{' '}{t('The lab\'s own layers are archived on Zenodo:', 'Les couches du laboratoire sont archivées sur Zenodo :')}{' '}<a href={ZENODO_DOI} target="_blank" rel="noopener noreferrer" onClick={() => count('zenodo')} className="font-medium text-[#4b4759] underline underline-offset-2 hover:text-wood-900">{ZENODO_DOI.replace('https://doi.org/', 'doi:')}<span className="sr-only">{t(' (opens in a new tab)', ' (s’ouvre dans un nouvel onglet)')}</span></a>.{' '}<a href="#contact" className="text-[#4b4759] font-medium hover:underline">{t('Tell us how you use them.', 'Dites-nous comment vous les utilisez.')}</a></p>
        <details open={!canFolder} className="text-xs text-gray-500">
          <summary className="cursor-pointer py-1">{t(`For scripts: all files, ${size(totalMb)}`, `Pour les scripts : tous les fichiers, ${size(totalMb)}`)}</summary>
          <div className="space-y-2 pt-1">
            <button onClick={bulk} className="w-full inline-flex items-center justify-start text-left text-wood-900 gap-1.5 text-xs rounded-lg px-2 py-1.5 border border-gray-200 hover:bg-gray-50"><Download className="w-3.5 h-3.5" />{t('File list (.txt)', 'Liste des fichiers (.txt)')}</button>
            <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-lg pl-2 pr-1 py-1">
              <code className="flex-1 text-xs text-gray-700 truncate">{wget}</code>
              <button onClick={copy} aria-label={copied ? t('Copied', 'Copié') : t('Copy command', 'Copier la commande')} className="p-1.5 rounded text-gray-500 hover:bg-gray-200">{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}</button>
            </div>
          </div>
        </details>
      </details>
    </div>
  );

  return (
    <div className="pb-8">
      {/* Expanded fills the screen; on phones the panel becomes a scrolling sheet under the map so legends stay in view */}
      <div className={`flex flex-col md:flex-row overflow-hidden bg-[#e8eae8] ${expanded ? 'fixed inset-0 z-50' : 'relative w-full rounded-2xl card-shadow border border-gray-200 md:h-[clamp(560px,calc(100dvh-8rem),900px)]'}`}>
        <aside className={`order-2 md:order-1 md:w-[340px] shrink-0 bg-wood-50/95 md:border-r border-gray-200 md:overflow-y-auto ${expanded ? 'max-h-[45dvh] overflow-y-auto md:max-h-none' : ''}`}>{panel}</aside>
        <div className={`order-1 md:order-2 relative flex-1 ${expanded ? 'min-h-0' : 'h-[60dvh] min-h-[360px] md:h-auto'}`}>
          <button type="button" onClick={() => setExpanded(!expanded)} aria-pressed={expanded}
            title={expanded ? t('Exit expanded view (Esc)', 'Quitter le plein écran (Échap)') : t('Expand map', 'Agrandir la carte')}
            aria-label={expanded ? t('Exit expanded view', 'Quitter le plein écran') : t('Expand map', 'Agrandir la carte')}
            className="absolute top-3 left-3 z-10 w-8 h-8 rounded-lg bg-white/95 hover:bg-white shadow-md border border-gray-200 flex items-center justify-center">
            {expanded ? <Minimize2 className="w-4 h-4 text-sage-700" /> : <Maximize2 className="w-4 h-4 text-sage-700" />}
          </button>
          <UsefulLayersMap kbaOutline={kbaOutline} official={official} shown={comparing ? shown.slice(1) : shown} area={area} drawing={drawing} mapRef={mapRef} onPick={onPick}
            onArea={(a) => { setArea(a); setAreaName(''); setDrawing(false); setStatus(''); }} />
          {comparing && <SwipeCompare main={mapRef} layer={shown[0]} name={byId[shown[0].id].name[lang]} label={t('Compare layers: divider position', 'Comparer les couches : position du séparateur')} failedText={t('The layer could not load. Try again later.', 'La couche n’a pas pu être chargée. Réessayez plus tard.')} pos={split} onPos={setSplit} />}
          {pick && (
            <div className="absolute left-3 bottom-3 max-w-[min(320px,calc(100%-1.5rem))] bg-white/95 backdrop-blur rounded-xl shadow-lg border border-gray-200 p-3 text-xs">
              <div className="flex items-start justify-between gap-3 mb-1.5">
                <span className="text-gray-500 tabular-nums">{num(pick.lat, lang, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}°, {num(pick.lng, lang, { minimumFractionDigits: 3, maximumFractionDigits: 3 })}°</span>
                <button onClick={() => setPick(null)} aria-label={t('Close', 'Fermer')} className="text-gray-500 hover:text-wood-900"><X className="w-3.5 h-3.5" /></button>
              </div>
              {resolved.length ? (
                <dl className="space-y-1">
                  {resolved.map(({ def, variant }) => (
                    <div key={def.id} className="flex justify-between gap-3"><dt className="text-gray-500 truncate">{def.name[lang]}{def.variants.length > 1 ? ` · ${variant.name[lang]}` : ''}</dt><dd className="font-medium text-right tabular-nums">{pick.values[def.id] ?? '…'}</dd></div>
                  ))}
                </dl>
              ) : <p className="text-gray-500">{t('Turn on a layer to read its value here.', 'Activez une couche pour en lire la valeur ici.')}</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
