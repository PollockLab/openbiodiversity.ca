export type GbifTaxonLink = {
  name?: string;
  url?: string;
  rank?: string;
  taxonomicRank?: string;
  type?: string;
};

export type SpeciesMetadataLink = {
  source?: string;
  label?: string;
  url?: string;
};

export type SpeciesInfoLink = {
  href: string;
  label: string;
};

type SpeciesMetadataLinks = {
  gbif_taxa?: GbifTaxonLink[];
  links?: SpeciesMetadataLink[];
  iucn?: { url?: string } | null;
  inaturalist?: { url?: string };
};

const INFRASPECIFIC_RANK = /\b(?:subsp(?:ecies)?|ssp|var(?:iety)?|subvar(?:iety)?|f(?:orma)?|subf(?:orma)?)\.?\b/i;
const AUTHORITY_PARTICLES = new Set(['de', 'van', 'von', 'del', 'der', 'da', 'di', 'du', 'le', 'la', 'dos', 'ten', 'ter']);

export function isSpeciesLevelGbifTaxon(taxon: GbifTaxonLink): boolean {
  const name = taxon.name?.trim() ?? '';
  if (INFRASPECIFIC_RANK.test(name)) return false;

  const rank = (taxon.rank ?? taxon.taxonomicRank)?.trim().toLowerCase();
  if (rank) return rank === 'species';
  if (taxon.type?.toLowerCase() === 'species_key') return true;
  if (!name) return false;

  // GBIF metadata can omit rank. A lowercase third word is an infraspecific
  // epithet, while an uppercase word or parenthesized citation is authorship.
  const thirdWord = name.split(/\s+/)[2]?.replace(/^[([{]+/, '');
  if (thirdWord && /^[a-z]/.test(thirdWord) && !AUTHORITY_PARTICLES.has(thirdWord.toLowerCase())) return false;
  return true;
}

export function getIucnAssessmentUrl(meta: Pick<SpeciesMetadataLinks, 'links' | 'iucn'>): string | undefined {
  return meta.links?.find((link) => link.source?.toLowerCase() === 'iucn' && link.url)?.url ?? meta.iucn?.url;
}

export function getSpeciesInfoLinks(meta: SpeciesMetadataLinks): SpeciesInfoLink[] {
  const links: SpeciesInfoLink[] = (meta.gbif_taxa ?? [])
    .filter((taxon) => taxon.url && isSpeciesLevelGbifTaxon(taxon))
    .map((taxon) => ({ href: taxon.url!, label: taxon.name ? `GBIF: ${taxon.name}` : 'GBIF' }));

  if (meta.inaturalist?.url) links.push({ href: meta.inaturalist.url, label: 'iNaturalist' });

  for (const link of meta.links ?? []) {
    const source = link.source?.toLowerCase();
    if (!link.url || (source !== 'iucn' && source !== 'powo')) continue;
    links.push({
      href: link.url,
      label: link.label || (source === 'iucn' ? 'IUCN Red List' : 'Plants of the World Online (WCVP)'),
    });
  }

  const iucnUrl = getIucnAssessmentUrl(meta);
  if (iucnUrl && !links.some((link) => link.href === iucnUrl)) {
    links.push({ href: iucnUrl, label: 'IUCN Red List' });
  }
  return links.filter((link, index) => links.findIndex((other) => other.href === link.href) === index);
}
