export const YEAR_MIN = 1970;
export const YEAR_MAX = 2025;
export const YEAR_COLORS = ['#E0F8D0', '#809870', '#5C7050'] as const;
export const YEAR_MID_POSITION = 0.5;
export const YEAR_COLOR_POSITION_PROPERTY = 'year_color_position';

export interface YearLegendStop {
  quantile: 0 | 0.5 | 1;
  year: number;
  position: number;
}

export interface YearLegendData {
  stops: [YearLegendStop, YearLegendStop, YearLegendStop];
}

export interface YearStretchResult {
  points: GeoJSON.FeatureCollection;
  legend: YearLegendData | null;
}

// Mid-rank tied years against the complete file so dense record years occupy more of the ramp.
export function addYearColorPositions(points: GeoJSON.FeatureCollection): YearStretchResult {
  const counts = new Map<number, number>();
  for (const feature of points.features) {
    const year = feature.properties?.year;
    if (typeof year === 'number' && Number.isFinite(year)) counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  if (!counts.size) return { points, legend: null };

  const years = [...counts.keys()].sort((a, b) => a - b);
  const ranks = new Map<number, number>();
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  let before = 0;
  for (const year of years) {
    const count = counts.get(year)!;
    ranks.set(year, (before + count / 2) / total);
    before += count;
  }

  const rankAt = (year: number) => {
    let low = 0, high = years.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (years[middle] < year) low = middle + 1;
      else high = middle;
    }
    if (years[low] === year) return ranks.get(year)!;
    if (low === 0) return 0;
    if (low === years.length) return 1;
    const lowerYear = years[low - 1], upperYear = years[low];
    const lowerRank = ranks.get(lowerYear)!, upperRank = ranks.get(upperYear)!;
    return lowerRank + (upperRank - lowerRank) * (year - lowerYear) / (upperYear - lowerYear);
  };

  const minRank = rankAt(YEAR_MIN), maxRank = rankAt(YEAR_MAX);
  const positionAtYear = (year: number) => {
    if (year <= YEAR_MIN) return 0;
    if (year >= YEAR_MAX) return 1;
    const position = maxRank > minRank
      ? (rankAt(year) - minRank) / (maxRank - minRank)
      : (year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN);
    return Math.max(0, Math.min(1, position));
  };
  const positionByYear = new Map(years.map((year) => [year, positionAtYear(year)]));
  const minYear = years[0], maxYear = years[years.length - 1];
  const medianYear = years.find((year) => ranks.get(year)! >= YEAR_MID_POSITION) ?? maxYear;
  const legend: YearLegendData = {
    stops: [
      { quantile: 0, year: minYear, position: positionByYear.get(minYear)! },
      { quantile: 0.5, year: medianYear, position: positionByYear.get(medianYear)! },
      { quantile: 1, year: maxYear, position: positionByYear.get(maxYear)! },
    ],
  };

  return {
    points: {
      ...points,
      features: points.features.map((feature) => {
        const year = feature.properties?.year;
        if (typeof year !== 'number' || !Number.isFinite(year)) return feature;
        return {
          ...feature,
          properties: { ...feature.properties, [YEAR_COLOR_POSITION_PROPERTY]: positionByYear.get(year) },
        };
      }),
    },
    legend,
  };
}

export function yearColorAtPosition(position: number): string {
  const p = Math.max(0, Math.min(1, position));
  const start = p <= YEAR_MID_POSITION ? YEAR_COLORS[0] : YEAR_COLORS[1];
  const end = p <= YEAR_MID_POSITION ? YEAR_COLORS[1] : YEAR_COLORS[2];
  const fraction = p <= YEAR_MID_POSITION ? p / YEAR_MID_POSITION : (p - YEAR_MID_POSITION) / (1 - YEAR_MID_POSITION);
  const channel = (color: string, index: number) => Number.parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
  return `#${[0, 1, 2].map((index) => Math.round(channel(start, index) + (channel(end, index) - channel(start, index)) * fraction).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}
