// Written by scripts/sampling_gaps.py: per taxon, the lower bounds of gap classes 2 to 5 (GBIF records per 10 km cell)
export const GAP_BREAKS: Record<string, number[]> = {"all": [1, 10, 30, 100], "plants": [1, 4, 10, 30], "birds": [1, 20, 60, 200], "arthropods": [1, 4, 10, 40], "mammals": [1, 2, 3, 9], "amphibians": [1, 2, 4, 10], "reptiles": [1, 2, 3, 9]};
// Content hash of the COGs, sent to the tiler so a rebuild is not served from its cache
export const GAP_VERSION = '522c2e1e';
