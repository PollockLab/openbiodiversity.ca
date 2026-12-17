/// <reference types="vite/client" />

// shpjs ships no types: it takes a zipped shapefile and returns GeoJSON in longitude/latitude
declare module 'shpjs' { const shp: (zip: ArrayBuffer) => Promise<GeoJSON.FeatureCollection | GeoJSON.FeatureCollection[]>; export default shp; }
