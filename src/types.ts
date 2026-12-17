/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface BiodiversityLayer {
  id: string;
  name: string;
  nameFr?: string;
  category: 'Conservation' | 'Climate' | 'Habitat' | 'Human Footprint';
  description: string;
  descriptionFr?: string;
  significance: string;
  significanceFr?: string;
  source: string;
  resolution: string;
  coverage: string;
  coverageFr?: string;
  format: string;
  formatFr?: string;
}

export interface SDMModel {
  id: string;
  scientificName: string;
  ecccSlug: string; // ECCC_2026 SDM COG slug
  commonName: string;
  commonNameFr?: string;
  taxonGroup: 'Mammal' | 'Bird' | 'Reptile' | 'Amphibian' | 'Plant';
  statuses?: SpeciesStatuses;
}

export interface SpeciesStatuses {
  iucn?: string;
  cosewic?: {
    status: string;
    scope?: string;
    date?: string;
    source?: string;
  };
  // US Endangered Species Act and Mexico's NOM-059-SEMARNAT-2010: one overall status each, picked from the
  // listed units in the species' metadata file (see sdmSpeciesMetadata.ts)
  usEsa?: {
    status: string;
    entity?: string;
    date?: string;
    source?: string;
    url?: string;
  };
  mxNom059?: {
    status: string;
    source?: string;
  };
  bachman2024?: {
    predictedThreat: string;
    probabilityThreatened?: number;
    interval95?: [number, number];
    confidence?: string;
    source?: string;
  };
}

