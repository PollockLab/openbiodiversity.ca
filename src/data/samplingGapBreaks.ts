// Written by scripts/sampling_gaps.py: per taxon, the lower bounds of gap classes 2 to 5 (GBIF records per 10 km cell)
export const GAP_BREAKS: Record<string, number[]> = {"all": [1, 5, 30, 300], "plants": [1, 3, 10, 60], "birds": [1, 8, 60, 400], "arthropods": [1, 3, 10, 70], "mammals": [1, 2, 3, 10], "amphibians": [1, 2, 4, 10], "reptiles": [1, 2, 3, 10]};
