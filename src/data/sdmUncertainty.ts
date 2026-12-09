// Uncertainty layers for 1981-2010, written by the modelling pipeline:
// - Model agreement: the share of the ensemble's 4 models that predict the species present, stored as a byte
//   0, 25, 50, 75 or 100 (0 to 4 models), 255 is nodata. Overview levels average the bytes, so a value is
//   read as the nearest whole number of models.
// - Bivariate: suitability x agreement, a paletted byte of classes 1-9 with its colour table, 255 is nodata.
export const UNC_NODATA = 255;
export const AGREEMENT_MODELS = 4;

type Lang = 'EN' | 'FR';
type Rgb = [number, number, number];

// 1 model (least agreement) is dark orange, 4 models (full agreement) is light
export const AGREEMENT_COLOURS: Record<number, Rgb> = {
  1: [179, 88, 6],
  2: [230, 133, 30],
  3: [253, 184, 99],
  4: [254, 232, 200],
};

// Number of models (0-4) agreeing the species is present, from a stored or overview-averaged byte
export function agreementModels(value: number): number | undefined {
  if (!Number.isFinite(value) || value < 0 || value > 100) return undefined;
  return Math.round(value / (100 / AGREEMENT_MODELS));
}

export function agreementLabel(value: number, lang: Lang): string | undefined {
  if (value === UNC_NODATA) return lang === 'EN' ? 'No data' : 'Aucune donnée';
  const n = agreementModels(value);
  if (n === undefined) return undefined;
  if (n === 0) return lang === 'EN' ? 'No model predicts the species here' : "Aucun modèle ne prédit l'espèce ici";
  return lang === 'EN'
    ? `${n} of ${AGREEMENT_MODELS} models agree the species is present`
    : `${n} modèle${n > 1 ? 's' : ''} sur ${AGREEMENT_MODELS} prédi${n > 1 ? 'sent' : 't'} la présence de l'espèce`;
}

// titiler colormap: overview-averaged bytes fall to the nearest number of models; 0 models stays clear
export const AGREEMENT_COLORMAP: [[number, number], [number, number, number, number]][] = [1, 2, 3, 4].map((n) => {
  const step = 100 / AGREEMENT_MODELS;
  return [[(n - 0.5) * step, n === AGREEMENT_MODELS ? 101 : (n + 0.5) * step], [...AGREEMENT_COLOURS[n], 255]];
});

// The bivariate COG's own colour table. Rows are model agreement (all 4 agree, 3 of 4 agree, split 2-2),
// columns are suitability (low, medium, high); read from the class each cell takes against the two source layers.
export const BIVARIATE_COLOURS: Record<number, Rgb> = {
  1: [230, 228, 217], 2: [184, 168, 176], 3: [139, 111, 137],
  4: [230, 173, 144], 5: [190, 120, 109], 6: [150, 69, 75],
  7: [217, 117, 74], 8: [183, 69, 45], 9: [147, 0, 18],
};
export const BIVARIATE_AGREEMENT: [string, string][] = [
  ['All 4 models agree', 'Les 4 modèles concordent'],
  ['3 of 4 models agree', '3 modèles sur 4 concordent'],
  ['Models split 2–2', 'Modèles partagés 2–2'],
];
export const BIVARIATE_SUITABILITY: [string, string][] = [
  ['Low', 'Faible'],
  ['Medium', 'Moyenne'],
  ['High', 'Élevée'],
];

// Class 1 (low suitability, all 4 models agree) is drawn clear so the grey doesn't cover the map
export const BIVARIATE_CLEAR = new Set([1]);
export const BIVARIATE_COLORMAP: Record<string, [number, number, number, number]> = Object.fromEntries(
  Object.entries(BIVARIATE_COLOURS).map(([k, rgb]) => [k, [...rgb, BIVARIATE_CLEAR.has(Number(k)) ? 0 : 255]]),
);

export function bivariateLabel(value: number, lang: Lang): string | undefined {
  if (value === UNC_NODATA) return lang === 'EN' ? 'No data' : 'Aucune donnée';
  if (!Number.isInteger(value) || value < 1 || value > 9) return undefined;
  const i = lang === 'EN' ? 0 : 1;
  const agreement = BIVARIATE_AGREEMENT[Math.floor((value - 1) / 3)][i];
  const suitability = BIVARIATE_SUITABILITY[(value - 1) % 3][i];
  return lang === 'EN' ? `${suitability} suitability · ${agreement}` : `Convenance ${suitability.toLowerCase()} · ${agreement}`;
}

export const rgb = ([r, g, b]: Rgb) => `rgb(${r},${g},${b})`;
