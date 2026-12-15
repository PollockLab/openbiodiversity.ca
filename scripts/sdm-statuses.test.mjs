import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractSpeciesStatuses } from './sdm-statuses.mjs';

describe('extractSpeciesStatuses', () => {
  it('retains the available COSEWIC scope and Bachman prediction metadata', () => {
    assert.deepEqual(extractSpeciesStatuses({
      cosewic_status: 'Threatened',
      cosewic_scope: 'Western population',
      cosewic_date: '2024',
      plant_extinction_risk: {
        predicted_threat: 'not threatened',
        probability_threatened: 0.024,
        interval_95: [0.008, 0.042],
        confidence: 'confident',
        source: 'Bachman et al. 2024, doi:10.1111/nph.19592',
      },
    }), {
      cosewic: { status: 'Threatened', scope: 'Western population', date: '2024' },
      bachman2024: {
        predictedThreat: 'not threatened',
        probabilityThreatened: 0.024,
        interval95: [0.008, 0.042],
        confidence: 'confident',
        source: 'Bachman et al. 2024, doi:10.1111/nph.19592',
      },
    });
  });

  it('omits absent, blank, and malformed source values without inventing statuses', () => {
    assert.deepEqual(extractSpeciesStatuses({
      cosewic_status: ' ',
      plant_extinction_risk: {
        predicted_threat: '',
        probability_threatened: '0.5',
        interval_95: [0.1, null],
      },
    }), {});
    assert.deepEqual(extractSpeciesStatuses(null), {});
  });

  it('retains only the Bachman fields actually supplied', () => {
    assert.deepEqual(extractSpeciesStatuses({
      plant_extinction_risk: { predicted_threat: 'threatened' },
    }), { bachman2024: { predictedThreat: 'threatened' } });
  });
});
