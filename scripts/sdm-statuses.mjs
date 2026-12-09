const text = (value) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const finite = (value) => typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export function extractSpeciesStatuses(metadata) {
  if (!metadata || typeof metadata !== 'object') return {};

  const statuses = {};
  const cosewicStatus = text(metadata.cosewic_status);
  if (cosewicStatus) {
    const cosewic = { status: cosewicStatus };
    const scope = text(metadata.cosewic_scope);
    const date = text(metadata.cosewic_date);
    const source = text(metadata.cosewic_source);
    if (scope) cosewic.scope = scope;
    if (date) cosewic.date = date;
    if (source) cosewic.source = source;
    statuses.cosewic = cosewic;
  }

  const risk = metadata.plant_extinction_risk;
  const predictedThreat = text(risk?.predicted_threat);
  if (predictedThreat) {
    const bachman = { predictedThreat };
    const confidence = text(risk.confidence);
    const probabilityThreatened = finite(risk.probability_threatened);
    const interval95 = Array.isArray(risk.interval_95) && risk.interval_95.length === 2
      ? risk.interval_95.map(finite)
      : undefined;
    const source = text(risk.source);
    if (confidence) bachman.confidence = confidence;
    if (probabilityThreatened !== undefined) bachman.probabilityThreatened = probabilityThreatened;
    if (interval95?.every((value) => value !== undefined)) bachman.interval95 = interval95;
    if (source) bachman.source = source;
    statuses.bachman2024 = bachman;
  }

  return statuses;
}
