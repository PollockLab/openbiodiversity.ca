import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { esaStatusInfo, getSpeciesStatusEntries, hasBachmanPlantThreatBadge, hasIucnAssessment, iucnStatusTone, nom059StatusInfo, STATUS_TONE_CLASSES } from './sdmStatuses';

describe('getSpeciesStatusEntries', () => {
  it('uses the requested full-name and predicted-status labels in the species panel', () => {
    assert.deepEqual(getSpeciesStatusEntries({
      cosewic: { status: 'Endangered', scope: 'example population' },
      bachman2024: {
        predictedThreat: 'not threatened',
        confidence: 'confident',
        source: 'example source',
      },
    }), [
      {
        authority: 'cosewic',
        label: 'Canada (COSEWIC)',
        value: 'Endangered (example population)',
        displayValue: 'Canada (COSEWIC): Endangered (example population)',
        tone: 'critical',
        title: 'Canada (COSEWIC): Endangered (example population)',
      },
      {
        authority: 'bachman2024',
        label: 'Bachman et al. 2024 (predicted)',
        value: 'not threatened',
        displayValue: 'Predicted: Not Threatened',
        href: 'https://doi.org/10.1111/nph.19592',
        tone: 'not-threatened',
        title: 'Predicted: Not Threatened; confident; example source; Bachman et al. 2024 (predicted)',
      },
    ]);
  });

  it('omits unavailable and blank statuses', () => {
    assert.deepEqual(getSpeciesStatusEntries(), []);
    assert.deepEqual(getSpeciesStatusEntries({}), []);
    assert.deepEqual(getSpeciesStatusEntries({
      iucn: '  ',
      cosewic: { status: ' ' },
      bachman2024: { predictedThreat: 'example-prediction' },
    }).map(({ authority, displayValue }) => ({ authority, displayValue })), [
      { authority: 'bachman2024', displayValue: 'Predicted: example-prediction' },
    ]);
  });

  it('uses semantically consistent colors across authorities', () => {
    const statuses = getSpeciesStatusEntries({
      iucn: 'EN',
      cosewic: { status: 'Special Concern' },
      bachman2024: { predictedThreat: 'threatened' },
    });
    assert.deepEqual(statuses.map(({ tone }) => tone), ['critical', 'concern']);
    assert.deepEqual(getSpeciesStatusEntries({
      cosewic: { status: 'Not at Risk' },
      bachman2024: { predictedThreat: 'not threatened' },
    }).map(({ tone }) => tone), ['not-threatened', 'not-threatened']);
    assert.deepEqual(['Extinct', 'Extirpated', 'Endangered'].map((status) =>
      getSpeciesStatusEntries({ cosewic: { status } })[0].tone), ['critical', 'critical', 'critical']);
    assert.equal(getSpeciesStatusEntries({ cosewic: { status: 'Data Deficient' } })[0].tone, 'unknown');
    assert.equal(iucnStatusTone('EN'), getSpeciesStatusEntries({ cosewic: { status: 'Endangered' } })[0].tone);
    assert.equal(iucnStatusTone('VU'), getSpeciesStatusEntries({ cosewic: { status: 'Threatened' } })[0].tone);
    assert.equal(iucnStatusTone('LC'), getSpeciesStatusEntries({ cosewic: { status: 'Not at Risk' } })[0].tone);
    assert.equal(iucnStatusTone('DD'), 'unknown');
    assert.ok(STATUS_TONE_CLASSES.critical.includes('bg-red-50'));
  });

  it('localizes IUCN full names without repeating the code', () => {
    const [status] = getSpeciesStatusEntries({ iucn: 'LC' }, 'FR');
    assert.equal(status.displayValue, 'IUCN: Préoccupation mineure');
    assert.equal(status.title, 'IUCN: LC (Préoccupation mineure)');
  });

  it('links IUCN status labels only to the supplied species assessment URL', () => {
    const url = 'https://www.iucnredlist.org/species/29742/22167140';
    const [linked] = getSpeciesStatusEntries({ iucn: 'VU' }, 'EN', url);
    const [unlinked] = getSpeciesStatusEntries({ iucn: 'VU' });
    assert.equal(linked.displayValue, 'IUCN: Vulnerable');
    assert.equal(linked.href, url);
    assert.equal(unlinked.displayValue, 'IUCN: Vulnerable');
    assert.equal(unlinked.href, undefined);
  });

  it('shows only the IUCN assessment when a species also has a Bachman et al. 2024 prediction', () => {
    const assessed = getSpeciesStatusEntries({
      iucn: 'LC',
      cosewic: { status: 'Special Concern' },
      bachman2024: { predictedThreat: 'threatened' },
    });
    assert.deepEqual(assessed.map(({ authority, displayValue }) => ({ authority, displayValue })), [
      { authority: 'iucn', displayValue: 'IUCN: Least Concern' },
      { authority: 'cosewic', displayValue: 'Canada (COSEWIC): Special Concern' },
    ]);
    assert.equal(hasIucnAssessment({ iucn: 'LC' }), true);
  });

  it('keeps the Bachman et al. 2024 prediction when IUCN is Not Evaluated or blank', () => {
    const notEvaluated = getSpeciesStatusEntries({
      iucn: 'NE',
      bachman2024: { predictedThreat: 'threatened' },
    });
    assert.deepEqual(notEvaluated.map(({ authority, displayValue }) => ({ authority, displayValue })), [
      { authority: 'iucn', displayValue: 'IUCN: Not Evaluated' },
      { authority: 'bachman2024', displayValue: 'Predicted Threatened' },
    ]);
    assert.equal(hasIucnAssessment({ iucn: ' ne ' }), false);
    assert.equal(hasIucnAssessment({ iucn: '' }), false);
    assert.equal(hasIucnAssessment(), false);
  });

  it('labels each country with its authority, in English and French', () => {
    const statuses = {
      cosewic: { status: 'Threatened' },
      usEsa: { status: 'Experimental Population, Non-Essential', url: 'https://ecos.fws.gov/ecp/species/1' },
      mxNom059: { status: 'Pr' },
    };
    assert.deepEqual(getSpeciesStatusEntries(statuses).map(({ displayValue, tone }) => [displayValue, tone]), [
      ['Canada (COSEWIC): Threatened', 'threatened'],
      ['USA (ESA): Experimental population', 'unknown'],
      ['Mexico (NOM-059): Special protection', 'concern'],
    ]);
    assert.deepEqual(getSpeciesStatusEntries(statuses, 'FR').map(({ displayValue }) => displayValue), [
      'Canada (COSEPAC): Menacée',
      'États-Unis (ESA): Population expérimentale',
      'Mexique (NOM-059): Protection spéciale',
    ]);
    assert.equal(getSpeciesStatusEntries(statuses)[1].href, 'https://ecos.fws.gov/ecp/species/1');
  });

  it('maps every ESA status and NOM-059 category in the metadata to a readable label and tone', () => {
    assert.deepEqual(['Endangered', 'Threatened', 'Proposed Endangered', 'Recovery', 'Extinction', 'Under Review', 'Similarity of Appearance (Threatened)']
      .map((s) => [esaStatusInfo(s).en, esaStatusInfo(s).tone]), [
      ['Endangered', 'critical'], ['Threatened', 'threatened'], ['Proposed endangered', 'concern'], ['Delisted (recovered)', 'not-threatened'],
      ['Delisted (extinct)', 'critical'], ['Under review', 'unknown'], ['Threatened (similarity of appearance)', 'concern'],
    ]);
    assert.deepEqual(['E', 'P', 'A', 'Pr'].map((c) => nom059StatusInfo(c).en), ['Probably extinct in the wild', 'Endangered', 'Threatened', 'Special protection']);
    assert.equal(esaStatusInfo('Something new').en, 'Something new');
  });

  it('uses the exact predicted-threat label requested', () => {
    const [status] = getSpeciesStatusEntries({ bachman2024: { predictedThreat: 'threatened' } });
    assert.equal(status.displayValue, 'Predicted Threatened');
    assert.equal(status.href, 'https://doi.org/10.1111/nph.19592');
    assert.equal(status.tone, 'threatened');
  });

  it('shows the PT dropdown badge only for threatened plants without IUCN status', () => {
    const threatened = { bachman2024: { predictedThreat: 'Threatened' } };
    assert.equal(hasBachmanPlantThreatBadge('Plant', threatened), true);
    assert.equal(hasBachmanPlantThreatBadge('Plant', { ...threatened, iucn: 'LC' }), false);
    assert.equal(hasBachmanPlantThreatBadge('Plant', { ...threatened, iucn: '  ' }), true);
    assert.equal(hasBachmanPlantThreatBadge('Plant', { ...threatened, iucn: 'NE' }), true);
    assert.equal(hasBachmanPlantThreatBadge('Bird', threatened), false);
    assert.equal(hasBachmanPlantThreatBadge('Plant', { bachman2024: { predictedThreat: 'not threatened' } }), false);
    assert.equal(hasBachmanPlantThreatBadge('Plant', {}), false);
  });
});
