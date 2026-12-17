// Written by scripts/sampling_gaps.py: per taxon, the lower bounds of gap classes 2 to 5 (GBIF records per 10 km cell)
export const GAP_BREAKS: Record<string, number[]> = {"all": [1, 4, 30, 200], "plants": [1, 2, 8, 40], "birds": [1, 6, 50, 300], "arthropods": [1, 2, 9, 50], "mammals": [1, 2, 3, 10], "amphibians": [1, 2, 3, 10], "reptiles": [1, 2, 3, 8]};
