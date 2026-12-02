import type { ExpressionSpecification } from 'maplibre-gl';

export const OCC_IN = '#ffffff';
export const OCC_OUT = '#991b1b';
const OTHER = '#6b7280';
type L = [string, string]; // EN, FR

// The points file's `description` values; any other value is a record screened out before modelling
const ROLES: Record<string, L> = { 'used in model': ['Used in the model', 'Utilisée dans le modèle'], thinned: ['Thinned out', 'Écartée par éclaircissage'], 'temporal hold-out': ['Temporal hold-out', 'Réservée au test temporel'] };
const SCREENED: L = ['Screened out', 'Exclue au filtrage'];
export const occRole = (description: string, fr: boolean) => (ROLES[description] ?? SCREENED)[fr ? 1 : 0];

export type OccBy = 'range' | 'role' | 'year' | 'basis';
// Ways to colour the new run's GBIF points, from the attributes in its points file.
// 'range' is the test against the range polygon done in the worker; it has no legend here because its wording names the range's source
export const OCC_BY: Record<OccBy, { label: L; paint: ExpressionSpecification; legend?: [colour: string, en: string, fr: string][] }> = {
  range: { label: ['Range', 'Aire'], paint: ['case', ['==', ['get', 'inside'], false], OCC_OUT, OCC_IN] },
  role: {
    label: ['Use in model', 'Usage'],
    paint: ['match', ['get', 'description'], 'used in model', '#1d4ed8', 'thinned', '#ffffff', 'temporal hold-out', '#f59e0b', OTHER],
    legend: [['#1d4ed8', ...ROLES['used in model']], ['#ffffff', ...ROLES.thinned], ['#f59e0b', ...ROLES['temporal hold-out']], [OTHER, ...SCREENED]],
  },
  year: {
    label: ['Year', 'Année'],
    paint: ['interpolate', ['linear'], ['get', 'year'], 1970, '#440154', 2000, '#21918c', 2025, '#fde725'],
    legend: [['#440154', '1970 or earlier', '1970 ou avant'], ['#21918c', '2000', '2000'], ['#fde725', '2025 or later', '2025 ou après']],
  },
  basis: {
    label: ['Record type', 'Type de mention'],
    paint: ['match', ['get', 'basis_of_record'], 'HUMAN_OBSERVATION', '#ffffff', 'PRESERVED_SPECIMEN', '#7c3aed', OTHER],
    legend: [['#ffffff', 'Human observation', 'Observation humaine'], ['#7c3aed', 'Preserved specimen', 'Spécimen conservé'], [OTHER, 'Other', 'Autre']],
  },
};
export const occByOf = (v: string | null): OccBy => (v && Object.keys(OCC_BY).includes(v) ? (v as OccBy) : 'range');

export function OccBySelect({ lang, value, onChange }: { lang: string; value: OccBy; onChange: (b: OccBy) => void }) {
  const i = lang === 'EN' ? 0 : 1;
  return (
    <label className="flex min-h-6 items-center gap-1.5 pl-5">
      {i ? 'Couleur selon' : 'Colour by'}
      <select className="min-w-0 flex-1 rounded border border-gray-300 bg-white px-1 py-0.5" value={value} onChange={(e) => onChange(occByOf(e.target.value))}>
        {(Object.keys(OCC_BY) as OccBy[]).map((k) => <option key={k} value={k}>{OCC_BY[k].label[i]}</option>)}
      </select>
    </label>
  );
}
