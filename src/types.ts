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

export type ChallengeMetricType = 'Explorer' | 'Taxonomic' | 'VOI';

export interface CaseStudy {
  id: 'general' | 'kbas' | 'bc-parks' | 'newfoundland';
  title: string;
  titleFr?: string;
  description: string;
  descriptionFr?: string;
  background: string;
  backgroundFr?: string;
  guidance: string;
  guidanceFr?: string;
  metrics: {
    explorer: string;
    taxonomic: string;
    voi: string;
  };
  metricsFr?: {
    explorer: string;
    taxonomic: string;
    voi: string;
  };
  metricsGoal: {
    target: string;
    current: string;
    progress: number; // 0 to 100
  };
  featuredRegions?: string[];
  featuredRegionsFr?: string[];
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  observations: number;
  species: number;
  explorerScore: number; // 0-100% gap coverage
  taxonomicScore: number; // unique species multiplier
  voiScore: number; // Value of Information index
  primaryTaxon: string;
}
