/// <reference types="vite/client" />

// shpjs ships no types: it takes a zipped shapefile, or its parts, and returns GeoJSON in longitude/latitude
declare module 'shpjs' { const shp: (zip: ArrayBuffer | { shp: ArrayBuffer; dbf?: ArrayBuffer; prj?: ArrayBuffer; cpg?: ArrayBuffer }) => Promise<GeoJSON.FeatureCollection | GeoJSON.FeatureCollection[]>; export default shp; }
