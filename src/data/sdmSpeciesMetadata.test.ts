import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getMetadataSourceUrl, getSpeciesCosewicStatus, getSpeciesCountryStatuses, getSpeciesEsaStatus, getSpeciesMetadataDetails, getSpeciesNom059Status } from './sdmSpeciesMetadata';

describe('species metadata details', () => {
  it('filters threat placeholders while retaining named threats, use categories, and one selected COSEWIC status', () => {
    const details = getSpeciesMetadataDetails({
      iucn_threats: {
        source: 'IUCN Red List of Threatened Species',
        assessment_id: 123,
        year_published: 2020,
        threats: [
          { code: '1.1', name: 'Housing', class: 'Development' },
          { code: '99', name: 'Other', class: 'Other' },
          { code: '98', name: 'Motivation Unknown/Unrecorded' },
          { code: '97', name: 'Unspecified' },
          {},
        ],
      },
      uses: [
        { source: 'IUCN Red List use and trade', categories: [{ category: 'Food', code: '1' }, {}] },
        { source: 'No categories', categories: [{ category: ' ' }] },
      ],
      cosewic: {
        source: 'COSEWIC assessments',
        units: [
          { name: 'Species name', population: 'Eastern population', status: 'Threatened', assessment_date: '2024' },
          { status: ' ' },
        ],
      },
    });

    assert.deepEqual(details.iucnThreats?.threats, [{ code: '1.1', name: 'Housing', class: 'Development' }]);
    assert.deepEqual(details.uses, [
      { source: 'IUCN Red List use and trade', categories: [{ category: 'Food', code: '1' }] },
    ]);
    assert.deepEqual(details.cosewicStatus, {
      status: 'Threatened',
      date: '2024',
      source: 'COSEWIC assessments',
    });
  });

  it('omits empty and unavailable records without inventing detail', () => {
    assert.deepEqual(getSpeciesMetadataDetails({
      iucn_threats: null,
      uses: null,
      cosewic: { source: 'COSEWIC assessments', units: [] },
    }), { iucnThreats: undefined, uses: [], cosewicStatus: undefined });
  });
});

describe('COSEWIC species badge selection', () => {
  it('prefers an explicit species-wide status over newer population assessments', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Ursus americanus', {
      source: 'COSEWIC assessments',
      units: [
        { name: 'Ursus americanus', population: 'Western population', status: 'Threatened', assessment_date: 'May 2024' },
        { name: 'Ursus americanus', status: 'Not at Risk', assessment_date: 'April 1999' },
      ],
    }), {
      status: 'Not at Risk',
      date: 'April 1999',
      source: 'COSEWIC assessments',
    });
  });

  it('breaks a tie in unit counts by the more severe status when no species-wide unit exists', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Rangifer tarandus', {
      units: [
        { name: 'Rangifer tarandus', population: 'Boreal population', status: 'Threatened', assessment_date: 'November 2014' },
        { name: 'Rangifer tarandus', population: 'Dolphin and Union population', status: 'Endangered', assessment_date: 'November 2017' },
        { name: 'Rangifer tarandus dawsoni', status: 'Extinct', assessment_date: 'May 2000' },
      ],
    }), {
      status: 'Endangered',
      date: 'November 2017',
    });
  });

  it('uses the status most units share', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Example species', {
      units: [
        { name: 'Example species', population: 'A population', status: 'Special Concern', assessment_date: 'May 2010' },
        { name: 'Example species', population: 'B population', status: 'SC', assessment_date: 'April 2012' },
        { name: 'Example species', population: 'C population', status: 'Endangered', assessment_date: 'November 2023' },
      ],
    }), { status: 'SC', date: 'April 2012' });
  });

  it('picks the majority status for caribou-like species with many populations and subspecies', () => {
    const unit = (population: string | null, status: string, assessment_date: string, name = 'Rangifer tarandus') =>
      ({ name, population, status, assessment_date });
    assert.deepEqual(getSpeciesCosewicStatus('Rangifer tarandus', {
      source: 'COSEWIC assessments',
      units: [
        unit(null, 'Extinct', 'May 2000', 'Rangifer tarandus dawsoni'),
        unit('Atlantic-Gaspésie population', 'Endangered', 'November 2014'),
        unit('Central Mountain population', 'Endangered', 'May 2014'),
        unit('Dolphin and Union population', 'Endangered', 'November 2017'),
        unit('Eastern Migratory population', 'Endangered', 'April 2017'),
        unit('Southern Mountain population', 'Endangered', 'May 2014'),
        unit('Torngat Mountains population', 'Endangered', 'November 2016'),
        unit('Barren-ground population', 'Threatened', 'November 2016'),
        unit('Boreal population', 'Threatened', 'November 2014'),
        unit(null, 'Threatened', 'November 2015', 'Rangifer tarandus pearyi'),
        unit('Newfoundland population', 'Special Concern', 'November 2014'),
        unit('Northern Mountain population', 'Special Concern', 'May 2014'),
      ],
    }), { status: 'Endangered', date: 'November 2017', source: 'COSEWIC assessments' });
  });

  it('ignores Extinct and Extirpated units while any living unit is assessed (grizzly-like)', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Ursus arctos', {
      units: [
        { name: 'Ursus arctos', population: 'Ungava population', status: 'Extinct', assessment_date: 'May 2012' },
        { name: 'Ursus arctos', population: 'Western population', status: 'Special Concern', assessment_date: 'May 2012' },
      ],
    }), { status: 'Special Concern', date: 'May 2012' });
    assert.equal(getSpeciesCosewicStatus('Example species', {
      units: [
        { name: 'Example species', population: 'A population', status: 'XT', assessment_date: 'May 2015' },
        { name: 'Example species', population: 'B population', status: 'Extirpated', assessment_date: 'May 2016' },
        { name: 'Example species', population: 'C population', status: 'Not at Risk', assessment_date: 'May 2001' },
      ],
    })?.status, 'Not at Risk');
  });

  it('uses the most common lost status when every unit is Extinct or Extirpated', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Example species', {
      units: [
        { name: 'Example species', population: 'A population', status: 'Extinct', assessment_date: 'May 2000' },
        { name: 'Example species', population: 'B population', status: 'Extirpated', assessment_date: 'May 2010' },
        { name: 'Example species', population: 'C population', status: 'XT', assessment_date: 'May 2005' },
      ],
    }), { status: 'Extirpated', date: 'May 2010' });
  });

  it('breaks a tie among living statuses by the more severe one, whatever the dates', () => {
    assert.deepEqual(getSpeciesCosewicStatus('Bison bison', {
      units: [
        { name: 'Bison bison athabascae', status: 'Special Concern', assessment_date: 'November 2023' },
        { name: 'Bison bison bison', status: 'Threatened', assessment_date: 'April 2013' },
      ],
    }), { status: 'Threatened', date: 'April 2013' });
  });

  it('omits a badge when there is no nonblank COSEWIC status', () => {
    assert.equal(getSpeciesCosewicStatus('Sorex hoyi', { units: [{ status: ' ' }] }), undefined);
  });
});

describe('species metadata source links', () => {
  it('uses the supplied species-specific IUCN URL for IUCN data', () => {
    const url = 'https://www.iucnredlist.org/species/29742/22167140';
    assert.equal(getMetadataSourceUrl({ source: 'IUCN Red List use and trade' }, [], url), url);
  });

  it('links only explicit URLs or DOIs and rejects non-web schemes', () => {
    assert.equal(getMetadataSourceUrl({ source: 'Plant use', citation: 'doi:10.1002/ppp3.10642' }), 'https://doi.org/10.1002/ppp3.10642');
    assert.equal(getMetadataSourceUrl({
      source: 'World Checklist of Useful Plant Species',
      citation: 'doi:10.5063/F1CV4G34',
    }, [{ source: 'powo', label: 'Plants of the World Online (WCVP)', url: 'https://powo.science.kew.org/taxon/example' }]), 'https://doi.org/10.5063/F1CV4G34');
    assert.equal(getMetadataSourceUrl({ source: 'COSEWIC assessments' }, [{ source: 'cosewic', url: 'https://example.org/cosewic-source' }]), 'https://example.org/cosewic-source');
    assert.equal(getMetadataSourceUrl({ source: 'COSEWIC', url: 'javascript:alert(1)' }), undefined);
    assert.equal(getMetadataSourceUrl({ source: 'COSEWIC assessments' }), undefined);
  });
});

describe('US (ESA) and Mexico (NOM-059) badge selection', () => {
  it('picks a real listing over experimental populations and reviews (grizzly-like)', () => {
    assert.deepEqual(getSpeciesEsaStatus('Ursus arctos', {
      source: 'ECOS',
      units: [
        { name: 'Ursus arctos horribilis', entity: 'Bitterroot area', status: 'Experimental Population, Non-Essential', listing_date: '11-17-2000' },
        { name: 'Ursus arctos horribilis', entity: 'North Cascades', status: 'Experimental Population, Non-Essential', listing_date: null },
        { name: 'Ursus arctos horribilis', entity: 'Lower 48', status: 'Threatened', listing_date: '07-28-1975', url: 'https://ecos.fws.gov/ecp/species/7642' },
      ],
    }), { status: 'Threatened', entity: 'Lower 48', date: '07-28-1975', source: 'ECOS', url: 'https://ecos.fws.gov/ecp/species/7642' });
  });

  it('breaks a tie by the more severe listing and falls back to delisted units when nothing is listed', () => {
    assert.equal(getSpeciesEsaStatus('Example', { units: [
      { name: 'Example a', status: 'Threatened' },
      { name: 'Example b', status: 'Endangered' },
      { name: 'Example c', status: 'Under Review' },
    ] })?.status, 'Endangered');
    assert.equal(getSpeciesEsaStatus('Setophaga kirtlandii', { units: [{ name: 'Setophaga kirtlandii', status: 'Recovery' }] })?.status, 'Recovery');
    assert.equal(getSpeciesEsaStatus('Example', { units: [] }), undefined);
  });

  it('uses the NOM-059 category, leaving probably-extinct units out while another is listed', () => {
    assert.deepEqual(getSpeciesNom059Status('Bison bison', { source: 'NOM-059', units: [{ name: 'Bison bison', category: 'P' }] }), { status: 'P', source: 'NOM-059' });
    assert.equal(getSpeciesNom059Status('Example', { units: [{ name: 'Example a', category: 'E' }, { name: 'Example b', category: 'Pr' }] })?.status, 'Pr');
    assert.equal(getSpeciesNom059Status('Ursus arctos', { units: [{ name: 'Ursus arctos subsp. horribilis', category: 'E' }] })?.status, 'E');
  });

  it('collects only the countries that list the species', () => {
    assert.deepEqual(Object.keys(getSpeciesCountryStatuses({
      species: 'Example',
      cosewic: { units: [{ name: 'Example', status: 'Threatened' }] },
      us_esa: null,
      mx_nom059: { units: [{ name: 'Example', category: 'A' }] },
    })), ['cosewic', 'mxNom059']);
  });
});
