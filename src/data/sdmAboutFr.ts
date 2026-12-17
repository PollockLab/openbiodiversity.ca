// French versions of the English "about this model" sentences in the species metadata,
// rebuilt from their structured fields. A part we cannot rebuild keeps its English text.

export interface AboutMeta {
  taxonomy?: { summary?: string; notes?: string[] };
  predictors?: { summary?: string; covariates?: string[] } | null;
  breeding_window?: {
    summary?: string; window_source?: string | null; resident?: boolean | null; widened?: boolean | null;
    start?: string | null; end?: string | null; ebird_start?: string | null; ebird_end?: string | null; window_days?: number | null;
  } | null;
}
export interface AboutPart { text: string; lang: 'en' | 'fr' }

const COVARIATES: Record<string, string> = {
  Bio_1: 'la température moyenne annuelle', Bio_2: "l'amplitude thermique diurne moyenne", Bio_3: "l'isothermalité",
  Bio_4: 'la saisonnalité des températures', Bio_5: 'la température maximale du mois le plus chaud',
  Bio_6: 'la température minimale du mois le plus froid', Bio_7: "l'amplitude thermique annuelle",
  Bio_8: 'la température moyenne du trimestre le plus humide', Bio_9: 'la température moyenne du trimestre le plus sec',
  Bio_10: 'la température moyenne du trimestre le plus chaud', Bio_11: 'la température moyenne du trimestre le plus froid',
  Bio_12: 'les précipitations annuelles', Bio_13: 'les précipitations du mois le plus humide', Bio_14: 'les précipitations du mois le plus sec',
  Bio_15: 'la saisonnalité des précipitations', Bio_16: 'les précipitations du trimestre le plus humide',
  Bio_17: 'les précipitations du trimestre le plus sec', Bio_18: 'les précipitations du trimestre le plus chaud',
  Bio_19: 'les précipitations du trimestre le plus froid', Bio_gdd0: 'les degrés-jours de croissance au-dessus de 0 °C',
  Bio_fcf: 'la fréquence des cycles gel-dégel', Elevation: "l'altitude", Slope: 'la pente', TRI: 'la rugosité du terrain',
  'Portion.Broadleaf': 'le couvert de forêt feuillue', 'Portion.Needleleaf': 'le couvert de forêt de conifères',
  'Portion.ShrubGrass': 'le couvert arbustif et herbacé', 'Portion.Water': "le couvert d'eau libre", 'Portion.Wetland': 'le couvert de milieux humides',
  'Portion.Urban': 'le couvert urbain', 'Portion.Crop': 'le couvert de terres cultivées', 'Portion.Barren': 'le couvert de sol nu, neige et glace',
  'Portion.Tundra': 'le couvert de végétation de toundra et polaire', 'Water.table.depth': 'la profondeur de la nappe phréatique',
  'LC.Water': "le couvert d'eau libre", 'LC.Needleleaf': 'le couvert de forêt de conifères', 'LC.Shrub': 'le couvert arbustif',
  'LC.Wetland': 'le couvert de milieux humides', 'LC.Cropland': 'le couvert de terres cultivées', 'LC.Broadleaf.Deciduous': 'le couvert de forêt feuillue décidue',
  'LC.Broadleaf.Evergreen': 'le couvert de forêt feuillue sempervirente', 'LC.Barren': 'le couvert de sol nu, neige et glace',
  'Landcover.entropy': "l'hétérogénéité de l'occupation du sol", 'Soil.phh2o': 'le pH du sol', 'Soil.bdod': 'la densité apparente du sol',
  'Soil.sand': 'la teneur en sable du sol', 'Soil.clay': 'la teneur en argile du sol', 'Soil.soc': 'le carbone organique du sol',
};

const sci = (s?: string) => s?.match(/<i>[^<]+<\/i>/)?.[0];
const de = (name: string) => /^<i>[AEIOUYH]/i.test(name) ? `d'${name}` : `de ${name}`;
const deX = (x: string) => x.replace(/^le /, 'du ').replace(/^les /, 'des ').replace(/^la /, 'de la ').replace(/^l'/, "de l'");
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} et ${xs[xs.length - 1]}`;
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const day = (md?: string | null) => {
  const [m, d] = (md ?? '').split('-').map(Number);
  return MONTHS[m - 1] && d >= 1 && d <= 31 ? `${d === 1 ? '1er' : d} ${MONTHS[m - 1]}` : undefined;
};
const span = (a?: string | null, b?: string | null) => { const [x, y] = [day(a), day(b)]; return x && y ? `du ${x} au ${y}` : undefined; };

function taxonomyFr(s: string): string | undefined {
  const name = sci(s);
  return name && s.startsWith('This species was modelled with the GBIF records published under')
    ? `Cette espèce a été modélisée avec les observations GBIF publiées sous ${name}.` : undefined;
}

function predictorsFr(p: NonNullable<AboutMeta['predictors']>): string | undefined {
  const name = sci(p.summary), fr = (p.covariates ?? []).map(c => COVARIATES[c]);
  if (!name || !fr.length || fr.some(x => !x)) return undefined;
  return `Selon notre modèle de gradient boosting (l'un des quatre modèles de notre méthode), la distribution prédite ${de(name)} dépend surtout ${list(fr.map(x => deX(x!)))}.`;
}

function breedingFr(b: NonNullable<AboutMeta['breeding_window']>): string | undefined {
  const name = sci(b.summary);
  if (!name) return undefined;
  if (b.resident && b.window_source === 'ebird_resident') return `Pour modéliser l'aire de répartition ${de(name)}, nous avons utilisé les observations de tous les mois, car eBird considère cette espèce comme résidente toute l'année.`;
  if (b.resident && b.window_source === 'override_tropical_resident') return `Pour modéliser l'aire de répartition ${de(name)}, nous avons utilisé les observations de tous les mois, car cette espèce est résidente dans la zone d'étude (la saison de nidification d'eBird pour cette espèce reflète les populations d'Amérique du Sud).`;
  if (b.resident) return undefined;
  const widened = b.widened ? span(b.start, b.end) : '';
  const tail = b.widened ? (widened ? `, élargie à ${b.window_days} jours (${widened})` : undefined) : '';
  if (tail === undefined) return undefined;
  const lead = `Pour modéliser la distribution en saison de nidification ${de(name)}, nous avons filtré les observations selon `;
  if (b.window_source === 'family_mean' || b.window_source === 'genus_mean') {
    const group = b.window_source === 'family_mean' ? 'sa famille' : 'son genre';
    const own = b.widened ? '' : ` (${span(b.start, b.end) ?? ''})`;
    return own === ' ()' ? undefined : `${lead}la saison de nidification eBird moyenne des espèces nord-américaines de ${group}${own}${tail}.`;
  }
  if (['ebird_name', 'ebird_common_name', 'ebird_synonym', 'ebird_crosswalk'].includes(b.window_source ?? '')) {
    const e = span(b.ebird_start, b.ebird_end);
    return e ? `${lead}la saison de nidification définie par eBird (${e})${tail}.` : undefined;
  }
  return undefined;
}

/** The about sentences in order, each in French when it can be rebuilt, else in English. */
export function aboutParts(meta: AboutMeta, fr: boolean): AboutPart[] {
  const t = meta.taxonomy?.summary?.trim(), p = meta.predictors, b = meta.breeding_window;
  const parts: [string | undefined, (() => string | undefined) | undefined][] = [
    [t, t ? () => taxonomyFr(t) : undefined],
    ...(meta.taxonomy?.notes ?? []).map((n): [string, undefined] => [n.trim(), undefined]),
    [p?.summary?.trim(), p ? () => predictorsFr(p) : undefined],
    [b?.summary?.trim(), b ? () => breedingFr(b) : undefined],
  ];
  return parts.filter((x): x is [string, typeof x[1]] => !!x[0]).map(([en, toFr]) => {
    const f = fr ? toFr?.() : undefined;
    return f ? { text: f, lang: 'fr' } : { text: en, lang: 'en' };
  });
}
