import type { ExpressionSpecification } from 'maplibre-gl';
import { YEAR_COLOR_POSITION_PROPERTY, YEAR_COLORS, YEAR_MID_POSITION } from '../data/sdmYearStretch';

export const OCC_IN = '#ffffff';
export const OCC_OUT = '#991b1b';
export const OCC_RANGE_IN = '#FF69B4';
export const OCC_RANGE_OUT = '#FFFFFF';
// The uncertainty layers run to dark orange and red, so there the dark-red dots turn blue to stay apart from the darkest cells
const OCC_OUT_UNC = '#2563eb';
const OTHER = '#6b7280';
type L = [string, string]; // EN, FR

// The points file's `description` values; any other value is a record screened out before modelling
const ROLES: Record<string, L> = { 'used in model': ['Used in the model', 'Utilisée dans le modèle'], thinned: ['Thinned out', 'Écartée par éclaircissage'], 'temporal hold-out': ['Temporal hold-out', 'Réservée au test temporel'] };
const SCREENED: L = ['Screened out', 'Exclue au filtrage'];
export const occRole = (description: string, fr: boolean) => (ROLES[description] ?? SCREENED)[fr ? 1 : 0];

export type OccBy = 'range' | 'role' | 'year' | 'basis' | 'source' | 'precision' | 'value';
const SELECTABLE_OCC_BY: OccBy[] = ['role', 'range', 'year', 'basis'];
// Ways to colour the run's GBIF points, from the attributes in its points file.
// 'range' is the test against the range polygon done in the worker; it has no legend here because its wording names the range's source
export const OCC_BY: Record<OccBy, { label: L; paint: ExpressionSpecification; legend?: [colour: string, en: string, fr: string][] }> = {
  range: { label: ['Range', 'Aire'], paint: ['case', ['==', ['get', 'inside'], false], OCC_RANGE_OUT, OCC_RANGE_IN] },
  role: {
    label: ['Use in model', 'Usage'],
    paint: ['match', ['get', 'description'], 'used in model', '#FF69B4', 'thinned', '#C28B9C', 'temporal hold-out', '#93A887', '#FFFFFF'],
    legend: [['#FF69B4', ...ROLES['used in model']], ['#C28B9C', ...ROLES.thinned], ['#93A887', ...ROLES['temporal hold-out']], ['#FFFFFF', ...SCREENED]],
  },
  year: {
    label: ['Year', 'Année'],
    paint: ['case',
      ['==', ['typeof', ['get', YEAR_COLOR_POSITION_PROPERTY]], 'number'],
      ['interpolate', ['linear'], ['get', YEAR_COLOR_POSITION_PROPERTY], 0, YEAR_COLORS[0], YEAR_MID_POSITION, YEAR_COLORS[1], 1, YEAR_COLORS[2]],
      OTHER,
    ],
  },
  basis: {
    label: ['Record type', 'Type de mention'],
    paint: ['match', ['get', 'basis_of_record'], 'HUMAN_OBSERVATION', '#93A887', 'PRESERVED_SPECIMEN', '#FF69B4', '#FFFFFF'],
    legend: [['#93A887', 'Human observation', 'Observation humaine'], ['#FF69B4', 'Preserved specimen', 'Spécimen conservé'], ['#FFFFFF', 'Other', 'Autre']],
  },
  source: {
    label: ['Source', 'Source'],
    paint: ['match', ['get', 'inat'], 1, '#74ac00', '#ffffff'],
    legend: [['#74ac00', 'iNaturalist', 'iNaturalist'], ['#ffffff', 'Other sources', 'Autres sources']],
  },
  // GBIF's coordinate uncertainty in metres; many records give none
  precision: {
    label: ['Precision', 'Précision'],
    paint: ['case', ['!=', ['typeof', ['get', 'coord_uncertainty_m']], 'number'], OTHER, ['step', ['get', 'coord_uncertainty_m'], '#ffffff', 100, '#f59e0b', 1000, OCC_OUT]],
    legend: [['#ffffff', 'Within 100 m', 'À moins de 100 m'], ['#f59e0b', '100 m to 1 km', '100 m à 1 km'], [OCC_OUT, 'Over 1 km', 'Plus de 1 km'], [OTHER, 'Not given', 'Non précisée']],
  },
  // The present-day map's suitability under each record, filled in by SdmMap when chosen; records where the map is low are ones the model misses
  value: {
    label: ['Map value at record', 'Valeur de la carte'],
    paint: ['case', ['!=', ['typeof', ['get', 'map_value']], 'number'], OTHER, ['step', ['get', 'map_value'], OCC_OUT, 10, '#f59e0b', 50, '#ffffff']],
    legend: [['#ffffff', 'Map 50% or more', 'Carte à 50 % ou plus'], ['#f59e0b', 'Map 10 to 50%', 'Carte de 10 à 50 %'], [OCC_OUT, 'Map under 10%: model misses it', 'Carte sous 10 % : le modèle la manque'], [OTHER, 'No map value here', 'Pas de valeur ici']],
  },
};
export const occColour = (c: string, unc: boolean) => (unc && c === OCC_OUT ? OCC_OUT_UNC : c);
const swapOut = (e: unknown): unknown => (Array.isArray(e) ? e.map(swapOut) : typeof e === 'string' ? occColour(e, true) : e);
export const occPaint = (b: OccBy, unc: boolean) => (unc ? swapOut(OCC_BY[b].paint) : OCC_BY[b].paint) as ExpressionSpecification;
// Records are coloured by their use in the model unless a link asks for another colouring
export const DEFAULT_OCC_BY: OccBy = 'role';
export const occByOf = (v: string | null): OccBy => (v && SELECTABLE_OCC_BY.includes(v as OccBy) ? (v as OccBy) : DEFAULT_OCC_BY);

export function OccBySelect({ lang, value, onChange }: { lang: string; value: OccBy; onChange: (b: OccBy) => void }) {
  const i = lang === 'EN' ? 0 : 1;
  return (
    // Stacked so the longest option (French "Type de mention") is never cut off in the narrow panel
    <label className="flex flex-col gap-0.5 pl-5 text-gray-500">
      {i ? 'Couleur selon' : 'Colour by'}
      <select className="w-full rounded border border-gray-300 bg-white px-1 py-0.5 text-gray-700 focus-visible:outline-2 focus-visible:outline-sage-500" value={value} onChange={(e) => onChange(occByOf(e.target.value))}>
        {SELECTABLE_OCC_BY.map((k) => <option key={k} value={k}>{OCC_BY[k].label[i]}</option>)}
      </select>
    </label>
  );
}
