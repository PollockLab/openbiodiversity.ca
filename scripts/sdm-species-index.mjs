// Builds public/sdm-species.json from the run's species_index.json (20 MB, so the browser never fetches it).
// Usage: node scripts/sdm-species-index.mjs [local-species_index.json] or --refresh-statuses
import { readFile, writeFile } from 'node:fs/promises';
import { extractSpeciesStatuses } from './sdm-statuses.mjs';
import { decodeUtf8ByteEscapes } from '../src/data/utf8ByteEscapes.mjs';

const CACHE = new globalThis.URL('./.gbif-cache.json', import.meta.url);
const ITIS = 'Integrated Taxonomic Information System';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (s) => (s === s.toLowerCase() ? s.replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s);

// ITIS first, else case-insensitive majority vote (most common casing wins)
function pick(names, lang) {
  const l = names.filter((n) => n.language === lang && n.vernacularName?.trim());
  const itis = l.find((n) => n.source?.includes(ITIS));
  if (itis) return cap(decodeUtf8ByteEscapes(itis.vernacularName.trim()));
  const votes = new Map();
  for (const n of l) {
    const v = decodeUtf8ByteEscapes(n.vernacularName.trim()), k = v.toLowerCase();
    const e = votes.get(k) ?? { n: 0, cases: new Map() };
    e.n++; e.cases.set(v, (e.cases.get(v) ?? 0) + 1);
    votes.set(k, e);
  }
  const best = [...votes.values()].sort((a, b) => b.n - a.n)[0];
  return best && cap([...best.cases].sort((a, b) => b[1] - a[1])[0][0]);
}

async function gbif(path) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`https://api.gbif.org/v1/species/${path}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i >= 3) throw e;
      await sleep(500 * 2 ** i);
    }
  }
}
const vernacular = async (key) => (await gbif(`${key}/vernacularNames?limit=1000`)).results.map(({ vernacularName, language, source }) => ({ vernacularName, language, source }));
// The metadata now carries Catalogue of Life ids (7F2KB), which the v1 species API rejects, so those are matched by name to a backbone key
const backboneKey = async ({ key, name }) => {
  const k = clean(key);
  if (!k || /^\d+$/.test(k)) return k;
  const u = (await gbif(`match?name=${encodeURIComponent(name ?? '')}`)).usageKey;
  return u == null ? undefined : String(u);
};

const BASE = 'https://object-arbutus.alliancecan.ca/swift/v1/248dbfc7910f4bda8e2b6b034b580f1f/eckert-pollock-sdms/SDM_1km_fractional/viewer';
const URL = `${BASE}/species_index.json`;
const OUT = new globalThis.URL('../public/sdm-species.json', import.meta.url);
// Species with no GBIF record in Canada or the US (from find-non-ca-us-species.py) are not listed
const NON_CA_US = new globalThis.URL('./non-ca-us-species.json', import.meta.url);
// Hand-checked: marine species, and species whose range lies outside Canada and the US despite a few GBIF records there
const OUT_OF_SCOPE = new globalThis.URL('./out-of-scope-species.json', import.meta.url);
// native_countries in species_index.json (ISO codes) decides when present, else the GBIF list does; the hand-checked list always applies
const inCaUs = (e) => (Array.isArray(e.native_countries) ? e.native_countries.some((c) => c === 'CA' || c === 'US') : undefined);
const first = (v) => (Array.isArray(v) ? v[0] : v);
const clean = (v) => { const s = String(first(v) ?? '').trim(); return s === '' || s === 'NA' ? undefined : s; };

async function refreshStatuses() {
  const listed = JSON.parse(await readFile(OUT, 'utf8'));
  const cache = await readFile(CACHE, 'utf8').then(JSON.parse, () => ({}));
  const statuses = cache.__statuses ??= {};
  let next = 0;
  const missing = [];
  const failed = [];
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < listed.length) {
      const { slug } = listed[next++];
      for (let i = 0; ; i++) {
        try {
          const r = await fetch(`${BASE}/${slug}/${slug}_metadata_NA_NA_v1.json`);
          if (r.status === 404) {
            statuses[slug] = {};
            missing.push(slug);
            break;
          }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          statuses[slug] = extractSpeciesStatuses(await r.json());
          break;
        } catch (e) {
          if (i >= 3) {
            failed.push(`${slug}: ${e.message}`);
            break;
          }
          await sleep(1000 * 2 ** i);
        }
      }
    }
  }));
  if (failed.length > listed.length * 0.05) {
    throw new Error(`${failed.length}/${listed.length} metadata requests failed (>5%); manifest was not updated`);
  }
  await writeFile(CACHE, JSON.stringify(cache));
  const rows = listed.map((row) => {
    const existing = row.statuses ?? {};
    const nextStatuses = { ...(existing.iucn ? { iucn: existing.iucn } : {}), ...(statuses[row.slug] ?? {}) };
    const { statuses: _previousStatuses, ...base } = row;
    return Object.keys(nextStatuses).length ? { ...base, statuses: nextStatuses } : base;
  });
  await writeFile(OUT, JSON.stringify(rows));
  const count = (authority) => rows.filter((row) => row.statuses?.[authority]).length;
  console.log(`status coverage: IUCN ${count('iucn')}, COSEWIC ${count('cosewic')}, Bachman et al. 2024 ${count('bachman2024')} of ${rows.length}`);
  console.log(`metadata unavailable: ${missing.length}; metadata requests failed: ${failed.length}`);
  if (failed.length) console.error(`failed species: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ', ...' : ''}`);
}

try {
  if (process.argv[2] === '--refresh-statuses') {
    await refreshStatuses();
  } else {
  const src = process.argv[2];
  const index = JSON.parse(src ? await readFile(src, 'utf8') : await (async () => {
    const r = await fetch(URL);
    if (!r.ok) throw new Error(`species index fetch failed: HTTP ${r.status}`);
    return r.text();
  })());
  const entries = (index.species ?? []).map((e) => [e.id, e]);
  if (entries.length === 0) throw new Error('species index has zero entries');
  const rows = entries.map(([slug, e]) => {
    const sci = clean(e.species), cls = clean(e.class);
    if (!slug || !sci || !cls) throw new Error(`entry "${slug}" lacks id, species or class`);
    // IUCN comes from the index; other authorities are copied from each species' metadata file below.
    const iucnStatus = clean(e.redlist_category);
    const commonName = clean(e.common_name);
    return { slug, sci, ...(commonName ? { common: decodeUtf8ByteEscapes(commonName) } : {}), class: cls, ...(iucnStatus ? { statuses: { iucn: iucnStatus } } : {}) };
  }).sort((a, b) => a.sci.localeCompare(b.sci));

  const cache = await readFile(CACHE, 'utf8').then(JSON.parse, () => ({}));
  // Some species list several GBIF keys and the first can lack names (gulo-gulo), so fall through them in order
  // GBIF keys live only in each species' metadata file, cached with the names
  const meta = cache.__keys ??= {};
  const statusCache = cache.__statuses ??= {};
  let nm = 0;
  // Not cached, so the next run asks again; such species keep the index's name and get no French one
  const missing = [];
  const need = entries.filter(([slug]) => !(slug in meta) || !(slug in statusCache));
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (nm < need.length) {
      const [slug, e] = need[nm++];
      for (let i = 0; ; i++) {
        try {
          const r = await fetch(`${BASE}/${slug}/${slug}_metadata_NA_NA_v1.json`);
          if (r.status === 404) { missing.push(slug); break; }
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          // shortcut: plants list 3.4 GBIF taxa on average (synonyms), so only their accepted name is looked up; look up all if plant French names prove thin
          const metadata = await r.json();
          const taxa = (metadata.gbif_taxa ?? []).slice(0, e.class === 'Plants' ? 1 : undefined);
          meta[slug] = (await Promise.all(taxa.map(backboneKey))).filter(Boolean);
          statusCache[slug] = extractSpeciesStatuses(metadata);
          break;
        } catch (e) { if (i >= 3) { missing.push(slug); break; } await sleep(1000 * 2 ** i); }
      }
    }
  }));
  const keys = new Map(entries.map(([slug]) => [slug, meta[slug] ?? []]));
  for (const row of rows) {
    const merged = { ...(row.statuses ?? {}), ...(statusCache[row.slug] ?? {}) };
    if (Object.keys(merged).length) row.statuses = merged;
    else delete row.statuses;
  }
  const todo = [...new Set([...keys.values()].flat())].filter((k) => !(k in cache));
  const failed = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < todo.length) {
      const k = todo[next++];
      try { cache[k] = await vernacular(k); } catch (e) { failed.set(k, e.message); }
    }
  }));
  await writeFile(CACHE, JSON.stringify(cache));
  let kept = 0, failSpecies = 0;
  for (const r of rows) {
    const ks = keys.get(r.slug), got = ks.filter((k) => cache[k]);
    if (ks.length && !got.length) failSpecies++;
    const firstPick = (lang) => got.map((k) => pick(cache[k], lang)).find(Boolean);
    const en = firstPick('eng');
    // Isaac's common_name wins; GBIF fills the gaps (it calls Alces alces "Eurasian Elk")
    if (r.common) kept++;
    r.common = r.common ?? en;
    // Sentence case like the animal names; a leading backtick is a Hawaiian ʻokina typed as ASCII
    if (r.common) r.common = r.common.replace(/^`/, 'ʻ').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    const fr = firstPick('fra');
    if (fr) r.fr = fr[0].toUpperCase() + fr.slice(1);
  }
  if (missing.length) console.error(`no metadata for ${missing.length} species: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''}`);
  if (failed.size) console.error(`GBIF fetch failed for ${failed.size} keys (${failSpecies} species): ${[...new Set(failed.values())].join('; ')}`);
  if (failSpecies + missing.length > rows.length * 0.05) throw new Error(`${failSpecies + missing.length}/${rows.length} species lack metadata or failed GBIF fetch (>5%)`);
  const nonCaUs = new Set(JSON.parse(await readFile(NON_CA_US, 'utf8')));
  const outOfScope = JSON.parse(await readFile(OUT_OF_SCOPE, 'utf8'));
  // Every species in the run is either listed or left out for one of these reasons
  const flag = new Map(entries.map(([slug, e]) => [slug, inCaUs(e)]));
  const reason = (slug) => outOfScope[slug] ?? (flag.get(slug) === false ? 'not native to Canada or the US (native_countries)' : flag.get(slug) ? undefined : nonCaUs.has(slug) ? 'no GBIF record in Canada or the US' : undefined);
  const listed = rows.filter((r) => !reason(r.slug));
  await writeFile(OUT, JSON.stringify(listed));
  const tally = (xs) => Object.entries(Object.groupBy(xs, (x) => x)).map(([k, v]) => `${k} ${v.length}`).join(', ');
  console.log(`listed by class: ${tally(listed.map((r) => r.class))}`);
  console.log(`native_countries on ${[...flag.values()].filter((v) => v !== undefined).length}/${rows.length} species`);
  console.log(`listed without native_countries: ${listed.filter((r) => flag.get(r.slug) === undefined).length}`);
  console.log(`left out by reason: ${tally(rows.map((r) => reason(r.slug)).filter(Boolean))}`);
  console.log(`wrote ${listed.length} species to public/sdm-species.json (en ${rows.filter((r) => r.common).length}, fr ${rows.filter((r) => r.fr).length}, kept manifest name ${kept}, fetch failures ${failSpecies})`);
  console.log(`status coverage: IUCN ${listed.filter((r) => r.statuses?.iucn).length}, COSEWIC ${listed.filter((r) => r.statuses?.cosewic).length}, Bachman et al. 2024 ${listed.filter((r) => r.statuses?.bachman2024).length} of ${listed.length}`);
  }
} catch (err) {
  console.error(`sdm-species-index: ${err.message}`);
  process.exit(1);
}
