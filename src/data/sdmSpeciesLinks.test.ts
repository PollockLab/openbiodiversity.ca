import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getIucnAssessmentUrl, getSpeciesInfoLinks, isSpeciesLevelGbifTaxon } from './sdmSpeciesLinks';

describe('species information links', () => {
  it('keeps accepted species and species synonyms while excluding infraspecific GBIF taxa', () => {
    const links = getSpeciesInfoLinks({
      gbif_taxa: [
        { name: 'Brodiaea minor var. nana (Hoover) Hoover', url: 'https://gbif.org/variety' },
        { name: 'Brodiaea minor subsp. nana Hoover', url: 'https://gbif.org/subspecies' },
        { name: 'Brodiaea nana Hoover', url: 'https://gbif.org/species' },
        { name: 'Acer macounii Greene', url: 'https://gbif.org/synonym' },
        { name: 'Acer circinatum fulvum Henry', url: 'https://gbif.org/unmarked-infraspecific' },
      ],
    });
    assert.deepEqual(links.map(({ href }) => href), [
      'https://gbif.org/species',
      'https://gbif.org/synonym',
    ]);
  });

  it('uses explicit rank when supplied and does not render unnamed generic taxa', () => {
    assert.equal(isSpeciesLevelGbifTaxon({ name: 'Example plant', rank: 'SPECIES' }), true);
    assert.equal(isSpeciesLevelGbifTaxon({ name: 'Example plant', rank: 'SUBSPECIES' }), false);
    assert.equal(isSpeciesLevelGbifTaxon({ type: 'taxon_key', url: 'https://gbif.org/unknown' }), false);
  });

  it('adds available IUCN or POWO pages alongside iNaturalist', () => {
    const links = getSpeciesInfoLinks({
      links: [
        { source: 'iucn', label: 'IUCN Red List', url: 'https://iucnredlist.org/species/1' },
        { source: 'powo', label: 'Plants of the World Online (WCVP)', url: 'https://powo.science.kew.org/taxon/1' },
        { source: 'other', label: 'Ignored source', url: 'https://example.org' },
      ],
      iucn: { url: 'https://iucnredlist.org/species/1' },
      inaturalist: { url: 'https://inaturalist.org/taxa/1' },
    });
    assert.deepEqual(links, [
      { href: 'https://inaturalist.org/taxa/1', label: 'iNaturalist' },
      { href: 'https://iucnredlist.org/species/1', label: 'IUCN Red List' },
      { href: 'https://powo.science.kew.org/taxon/1', label: 'Plants of the World Online (WCVP)' },
    ]);
  });

  it('extracts only the species-specific IUCN assessment URL', () => {
    const url = 'https://www.iucnredlist.org/species/29742/22167140';
    assert.equal(getIucnAssessmentUrl({ links: [{ source: 'iucn', url }] }), url);
    assert.equal(getIucnAssessmentUrl({ links: [{ source: 'powo', url }] }), undefined);
    assert.equal(getIucnAssessmentUrl({ iucn: { url } }), url);
  });

  it('omits unavailable source and taxon links', () => {
    assert.deepEqual(getSpeciesInfoLinks({}), []);
    assert.deepEqual(getSpeciesInfoLinks({
      gbif_taxa: [{ name: 'Example subspecies', rank: 'SUBSPECIES', url: 'https://gbif.org/subspecies' }],
      links: [{ source: 'powo' }],
      inaturalist: {},
    }), []);
  });
});
