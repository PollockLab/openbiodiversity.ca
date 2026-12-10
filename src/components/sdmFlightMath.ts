// Small 4x4 column-major matrix helpers shared by the flight plane and the animals
export const M_PER_DEG = 111320;
export const rad = Math.PI / 180;

export type M4 = Float64Array;
export const ident = (): M4 => { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; };
export const mul = (a: ArrayLike<number>, b: ArrayLike<number>): M4 => {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
};
export const rot = (axis: 0 | 1 | 2, a: number): M4 => {
  const m = ident(), c = Math.cos(a), s = Math.sin(a);
  const [i, j] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1];
  m[i * 4 + i] = c; m[j * 4 + j] = c; m[i * 4 + j] = s; m[j * 4 + i] = -s;
  return m;
};
export const scale = (k: number): M4 => { const m = ident(); m[0] = m[5] = m[10] = k; return m; };
export const move = (x: number, y: number, z: number): M4 => { const m = ident(); m[12] = x; m[13] = y; m[14] = z; return m; };
// glTF (x left, y up, z forward) to the flight frame (x right, y forward, z up)
export const GLTF = (() => { const m = ident(); m.set([-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1]); return m; })();

// Metres east/north from a point, as longitude/latitude
export const offset = (lng: number, lat: number, east: number, north: number): [number, number] =>
  [lng + east / (M_PER_DEG * Math.cos(lat * rad)), lat + north / M_PER_DEG];
