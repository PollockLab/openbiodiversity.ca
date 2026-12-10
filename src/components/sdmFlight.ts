import maplibregl from 'maplibre-gl';
import { startHerd } from './sdmFlightAnimals';
import { setLimits } from './sdmLimits';
import { GLTF, M4, move, mul, offset, rad, rot, scale } from './sdmFlightMath';

// Flight mode: a little seaplane flown over the 3D terrain with the model draped on it, seen from behind.
// Loaded on demand from SdmMap, so none of this is in the main bundle. The caller sets up the terrain; this file owns the plane, the controls and the camera.
// The plane is a toy over a relief model: drawn SCALE times life size, flying high and fast. The model's cells are 1 km, so at life size and height one cell would fill the view

const SCALE = 136;
const SPEED = 2600; // m/s along the flight path
const CLEARANCE = 350; // m kept between the plane and the ground below and ahead: just enough that the toy's floats clear the ground and rooftops
const CEILING = 25000; // m above the ground
const MAX_BANK = 40, TURN_RATE = 38, BANK_RATE = 90; // degrees, degrees/s at full bank, degrees/s
const CLIMB = 20, DIVE = -25, CLIMB_RATE = 40; // degrees, degrees, degrees/s
const CHASE_BACK = 5200, CHASE_UP = 1700, LOOK_AHEAD = 3600, LOOK_UP = 0; // m: camera behind and above the plane, aiming ahead of it

// The plane: "SeaPlane Cessna 172" by KOG_THORNS (CC BY 4.0), baked by scripts/flight-model into one small .glb with the registration repainted QBL.
// Two nodes, body and propeller (the propeller's translation is its hub); y up, nose towards +z, metres
const MODEL_URL = `${import.meta.env.BASE_URL}models/seaplane/seaplane.glb`;
export const MODEL_CREDIT = 'Seaplane model by <a href="https://sketchfab.com/3d-models/seaplane-cessna-172-3924196d2ccf42c0ac8458d8f16a7910" target="_blank" rel="noopener noreferrer">KOG_THORNS</a> (CC BY 4.0)';
const PROP_RADIUS = 0.95; // m, for the blur disc
const ROLL_TIME = 1.4, ROLL_RADIUS = 220; // s for one barrel roll; m, the corkscrew's radius

type Prim = { pos: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint16Array | Uint32Array; material: number };
type Model = { body: Prim[]; prop: Prim[]; hub: number[]; images: ImageBitmap[]; materials: { texture: number; factor: number[]; blend: boolean }[] };

// Just enough glTF 2.0 binary to read our own baked file: no node hierarchy, sparse accessors or extensions
const loadModel = async (): Promise<Model> => {
  const buf = await (await fetch(MODEL_URL)).arrayBuffer();
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a glb');
  const jsonLen = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 20 + jsonLen + 8;
  const bytes = (v: number) => { const bv = doc.bufferViews[v]; return new Uint8Array(buf, bin + (bv.byteOffset ?? 0), bv.byteLength); };
  const accessor = (i: number) => {
    const a = doc.accessors[i], bv = doc.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as 'VEC3']!;
    const at = bin + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const T = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
    return new T(buf.slice(at, at + a.count * n * T.BYTES_PER_ELEMENT));
  };
  const prims = (mesh: number): Prim[] => doc.meshes[mesh].primitives.map((p: { attributes: Record<string, number>; indices: number; material: number }) => ({
    pos: accessor(p.attributes.POSITION) as Float32Array, normal: accessor(p.attributes.NORMAL) as Float32Array, uv: accessor(p.attributes.TEXCOORD_0) as Float32Array,
    index: accessor(p.indices) as Uint16Array | Uint32Array, material: p.material,
  }));
  const images = await Promise.all(doc.images.map((im: { bufferView: number; mimeType: string }) => createImageBitmap(new Blob([bytes(im.bufferView)], { type: im.mimeType }))));
  const body = doc.nodes.find((n: { name: string }) => n.name === 'body'), prop = doc.nodes.find((n: { name: string }) => n.name === 'propeller');
  return {
    body: prims(body.mesh), prop: prims(prop.mesh), hub: prop.translation ?? [0, 0, 0], images,
    materials: doc.materials.map((m: { alphaMode?: string; pbrMetallicRoughness: { baseColorTexture: { index: number }; baseColorFactor?: number[] } }) => ({
      texture: doc.textures[m.pbrMetallicRoughness.baseColorTexture.index].source, factor: m.pbrMetallicRoughness.baseColorFactor ?? [1, 1, 1, 1], blend: m.alphaMode === 'BLEND',
    })),
  };
};

const VS = `
attribute vec3 a_pos; attribute vec3 a_normal; attribute vec2 a_uv;
uniform mat4 u_matrix; uniform mat4 u_rot; uniform vec3 u_light;
varying vec2 v_uv; varying float v_light;
void main() {
  vec3 n = normalize((u_rot * vec4(a_normal, 0.0)).xyz);
  v_light = 0.55 + 0.45 * abs(dot(n, u_light)) + 0.1 * n.z;
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_pos, 1.0);
}`;
const FS = `
precision mediump float;
uniform sampler2D u_tex; uniform vec4 u_factor; uniform float u_solid;
varying vec2 v_uv; varying float v_light;
void main() {
  vec4 c = mix(texture2D(u_tex, v_uv), vec4(1.0), u_solid) * u_factor;
  gl_FragColor = vec4(c.rgb * v_light * c.a, c.a);
}`;

type Plane = { lng: number; lat: number; alt: number; heading: number; climb: number; bank: number; spin: number; roll: number };
type GL = WebGLRenderingContext | WebGL2RenderingContext;
type Drawable = { buffers: WebGLBuffer[]; count: number; type: number; material: number };

const planeLayer = (map: maplibregl.Map, plane: Plane): maplibregl.CustomLayerInterface => {
  let program: WebGLProgram | null = null;
  let model: Model | null = null;
  let parts: { body: Drawable[]; prop: Drawable[]; disc: Drawable; textures: WebGLTexture[] } | null = null;
  let loc: { pos: number; normal: number; uv: number; u: Record<string, WebGLUniformLocation | null> };
  const light = (() => { const v = [-0.45, -0.35, 0.82], l = Math.hypot(...v); return new Float32Array(v.map((x) => x / l)); })();
  const upload = (gl: GL, m: Model) => {
    const uint32 = 'bindVertexArray' in gl || !!gl.getExtension('OES_element_index_uint');
    const array = (data: ArrayBufferView, target: number) => { const b = gl.createBuffer()!; gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    const drawable = (p: Prim): Drawable => ({
      buffers: [array(p.pos, gl.ARRAY_BUFFER), array(p.normal, gl.ARRAY_BUFFER), array(p.uv, gl.ARRAY_BUFFER), array(p.index instanceof Uint32Array && !uint32 ? new Uint16Array(p.index) : p.index, gl.ELEMENT_ARRAY_BUFFER)],
      count: p.index.length, type: p.index instanceof Uint32Array && uint32 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, material: p.material,
    });
    // The prop's blur: a faint disc in the glTF frame, facing forward at the hub
    const n = 24, pos: number[] = [0, 0, 0.05], nor: number[] = [0, 0, 1], uv: number[] = [0, 0], idx: number[] = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * 2 * Math.PI; pos.push(Math.cos(a) * PROP_RADIUS, Math.sin(a) * PROP_RADIUS, 0.05); nor.push(0, 0, 1); uv.push(0, 0); if (i) idx.push(0, i, i + 1); }
    const disc = drawable({ pos: new Float32Array(pos), normal: new Float32Array(nor), uv: new Float32Array(uv), index: new Uint16Array(idx), material: -1 });
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const textures = m.images.map((im) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return t;
    });
    parts = { body: m.body.map(drawable), prop: m.prop.map(drawable), disc, textures };
  };
  return {
    id: 'flight-plane',
    type: 'custom',
    renderingMode: '3d',
    onAdd(_m, gl) {
      const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
      program = gl.createProgram()!;
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(program);
      const p = program;
      loc = { pos: gl.getAttribLocation(p, 'a_pos'), normal: gl.getAttribLocation(p, 'a_normal'), uv: gl.getAttribLocation(p, 'a_uv'),
        u: Object.fromEntries(['u_matrix', 'u_rot', 'u_light', 'u_tex', 'u_factor', 'u_solid'].map((u) => [u, gl.getUniformLocation(p, u)])) };
      // Buffers and textures go up inside render, where MapLibre expects GL state to change
      loadModel().then((m) => { model = m; map.triggerRepaint(); }).catch((e) => console.warn('flight: plane model failed to load', e));
    },
    render(gl, args) {
      if (!program) return;
      if (model && !parts) upload(gl, model);
      if (!parts) return;
      if ('bindVertexArray' in gl) gl.bindVertexArray(null); else gl.getExtension('OES_vertex_array_object')?.bindVertexArrayOES(null);
      gl.useProgram(program);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(loc.u.u_tex, 0);
      gl.uniform3fv(loc.u.u_light, light);
      // MapLibre's model frame is metres with y up (x east, y up, z south); turn it so z is up and y north, then heading, climb, bank, the enlarged plane, and glTF to flight axes
      const world0 = mul(mul(args.defaultProjectionData.mainMatrix as unknown as ArrayLike<number>, map.transform.getMatrixForModel([plane.lng, plane.lat], plane.alt) as unknown as ArrayLike<number>), rot(0, -Math.PI / 2));
      // A barrel roll (B) turns the drawn plane once round its nose and swings it along a small corkscrew; the flight path and camera carry on unchanged
      const h = plane.heading * rad, swing = Math.sin(plane.roll) * ROLL_RADIUS;
      const world = plane.roll ? mul(world0, move(Math.cos(h) * swing, -Math.sin(h) * swing, (1 - Math.cos(plane.roll)) * ROLL_RADIUS)) : world0;
      const attitude = mul(mul(mul(rot(2, -plane.heading * rad), rot(0, plane.climb * rad)), rot(1, plane.bank * rad + plane.roll)), GLTF);
      const base = mul(world, mul(attitude, scale(SCALE)));
      const hub = model!.hub, atHub = move(hub[0], hub[1], hub[2]), spin = rot(2, plane.spin);
      const draw = (d: Drawable, matrix: M4, normals: M4, blend: boolean) => {
        const mat = d.material >= 0 ? model!.materials[d.material] : null;
        if (!!mat?.blend !== blend && d.material >= 0) return;
        gl.depthMask(!blend);
        gl.uniformMatrix4fv(loc.u.u_matrix, false, new Float32Array(matrix));
        gl.uniformMatrix4fv(loc.u.u_rot, false, new Float32Array(normals));
        gl.uniform4fv(loc.u.u_factor, mat ? mat.factor : [0.3, 0.3, 0.32, 0.22]);
        gl.uniform1f(loc.u.u_solid, mat ? 0 : 1);
        if (mat) gl.bindTexture(gl.TEXTURE_2D, parts!.textures[mat.texture]);
        const [p, n, uv, idx] = d.buffers;
        for (const [l, b, size] of [[loc.pos, p, 3], [loc.normal, n, 3], [loc.uv, uv, 2]] as const) {
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.enableVertexAttribArray(l);
          gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
        gl.drawElements(gl.TRIANGLES, d.count, d.type, 0);
      };
      const propMatrix = mul(base, mul(atHub, spin)), propNormals = mul(attitude, spin);
      // Opaque parts, then glass, then the prop's blur on top
      for (const blend of [false, true]) {
        for (const d of parts.body) draw(d, base, attitude, blend);
        for (const d of parts.prop) draw(d, propMatrix, propNormals, blend);
      }
      draw(parts.disc, mul(base, atHub), attitude, true);
      gl.depthMask(true);
      for (const l of [loc.pos, loc.normal, loc.uv]) gl.disableVertexAttribArray(l);
    },
    onRemove(_m, gl) {
      for (const d of parts ? [...parts.body, ...parts.prop, parts.disc] : []) for (const b of d.buffers) gl.deleteBuffer(b);
      for (const t of parts?.textures ?? []) gl.deleteTexture(t);
      for (const im of model?.images ?? []) im.close();
      if (program) gl.deleteProgram(program);
    },
  };
};

const KEYS: Record<string, 'up' | 'down' | 'left' | 'right'> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
const HANDLERS = ['dragPan', 'dragRotate', 'scrollZoom', 'boxZoom', 'keyboard', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch'] as const;

// Flies from the point the plane was dropped on; returns a stop function (instant skips the ride back to the saved view).
// herd: the species and suitability layer to scatter animals over, for the species that have a model (see sdmFlightAnimals)
export const startFlight = (map: maplibregl.Map, start: maplibregl.LngLat, onEnd: () => void, herd?: { slug: string; cog: string }) => {
  const saved = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), maxPitch: map.getMaxPitch(), clamped: map.getCenterClampedToGround(), bounds: map.getMaxBounds(), minZoom: map.getMinZoom() };
  const handlers = HANDLERS.filter((h) => map[h].isEnabled());
  for (const h of handlers) map[h].disable();
  (document.activeElement as HTMLElement | null)?.blur?.();
  map.setMaxPitch(85);
  // The plane may fly off the continent, and its low chase camera sits outside the map's usual limits
  setLimits(map, null, 0);
  map.setCenterClampedToGround(false);

  const ground = (lng: number, lat: number) => map.queryTerrainElevation([lng, lat]) ?? 0;
  const plane: Plane = { lng: start.lng, lat: start.lat, alt: ground(start.lng, start.lat) + 6000, heading: map.getBearing(), climb: 0, bank: 0, spin: 0, roll: 0 };
  const animals = herd ? startHerd(map, herd.slug, herd.cog) : null;
  map.addLayer(planeLayer(map, plane));
  // The model's CC BY credit joins the map's attribution while flying: an empty source with a layer, since only sources in use are credited
  map.addSource('flight-credit', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: MODEL_CREDIT });
  map.addLayer({ id: 'flight-credit', type: 'circle', source: 'flight-credit' });

  const chase = () => {
    const h = plane.heading * rad, fx = Math.sin(h), fy = Math.cos(h);
    const [cl, ca] = offset(plane.lng, plane.lat, -fx * CHASE_BACK, -fy * CHASE_BACK);
    const [tl, ta] = offset(plane.lng, plane.lat, fx * LOOK_AHEAD, fy * LOOK_AHEAD);
    const camAlt = Math.max(plane.alt + CHASE_UP, ground(cl, ca) + 500);
    return map.calculateCameraOptionsFromTo(new maplibregl.LngLat(cl, ca), camAlt, new maplibregl.LngLat(tl, ta), plane.alt + LOOK_UP);
  };

  const input = { up: false, down: false, left: false, right: false };
  // Dragging on the map steers too (and is the only way on a touch screen): the offset from where the drag began is the stick
  let stick: { x0: number; y0: number; x: number; y: number } | null = null;
  const canvas = map.getCanvas();
  const onDown = (e: PointerEvent) => { stick = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY }; canvas.setPointerCapture?.(e.pointerId); };
  const onMove = (e: PointerEvent) => { if (stick) { stick.x = e.clientX; stick.y = e.clientY; } };
  const onUp = () => { stick = null; };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); stop(); return; }
    if (e.code === 'KeyB' || e.key === 'b' || e.key === 'B') {
      const el = e.target as HTMLElement | null;
      if (e.type === 'keydown' && !e.repeat && flying && rolling < 0 && !(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))) rolling = 0;
      return;
    }
    const k = KEYS[e.code] ?? KEYS[e.key];
    if (!k) return;
    e.preventDefault();
    input[k] = e.type === 'keydown';
  };
  const onBlur = () => { input.up = input.down = input.left = input.right = false; };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  let frame = 0, last = 0, flying = false, stopped = false, rolling = -1; // rolling: seconds into a barrel roll, or -1
  const approach = (v: number, target: number, rate: number, dt: number) => v + Math.max(-rate * dt, Math.min(rate * dt, target - v));
  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
    last = now;
    plane.spin = (plane.spin + dt * 28) % (2 * Math.PI);
    if (rolling >= 0) {
      rolling += dt;
      const t = Math.min(1, rolling / ROLL_TIME), eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      plane.roll = eased * 2 * Math.PI;
      if (t >= 1) { rolling = -1; plane.roll = 0; }
    }
    animals?.tick(dt, plane);
    if (!flying) { map.triggerRepaint(); return; }
    const sx = stick ? Math.max(-1, Math.min(1, (stick.x - stick.x0) / 90)) : 0;
    const sy = stick ? Math.max(-1, Math.min(1, (stick.y0 - stick.y) / 90)) : 0;
    const turn = (input.right ? 1 : 0) - (input.left ? 1 : 0) + sx;
    const pull = (input.up ? 1 : 0) - (input.down ? 1 : 0) + sy;
    plane.bank = approach(plane.bank, Math.max(-1, Math.min(1, turn)) * MAX_BANK, BANK_RATE, dt);
    plane.climb = approach(plane.climb, pull > 0 ? Math.min(1, pull) * CLIMB : pull < 0 ? Math.max(-1, pull) * -DIVE : 0, CLIMB_RATE, dt);
    plane.heading = (plane.heading + (plane.bank / MAX_BANK) * TURN_RATE * dt + 360) % 360;
    const d = SPEED * dt, h = plane.heading * rad, flat = d * Math.cos(plane.climb * rad);
    [plane.lng, plane.lat] = offset(plane.lng, plane.lat, Math.sin(h) * flat, Math.cos(h) * flat);
    plane.alt += d * Math.sin(plane.climb * rad);
    // Forgiving ground: look along the path and ease up over what is coming, never through it
    const here = ground(plane.lng, plane.lat);
    let floor = here;
    for (const ahead of [3000, 7000, 12000]) floor = Math.max(floor, ground(...offset(plane.lng, plane.lat, Math.sin(h) * ahead, Math.cos(h) * ahead)));
    floor += CLEARANCE;
    if (plane.alt < floor) { plane.alt += (floor - plane.alt) * Math.min(1, dt * 3); plane.climb = Math.max(plane.climb, 0); }
    plane.alt = Math.max(plane.alt, here + 300);
    plane.alt = Math.min(plane.alt, here + CEILING);
    map.jumpTo(chase());
  };
  // Swoop down to the chase view first, then hand over the controls
  map.easeTo({ ...chase(), duration: 1800 });
  map.once('moveend', () => { if (!stopped) flying = true; });
  frame = requestAnimationFrame(step);

  const stop = (instant = false) => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    if (map.getLayer('flight-plane')) map.removeLayer('flight-plane');
    animals?.stop();
    if (map.getLayer('flight-credit')) map.removeLayer('flight-credit');
    if (map.getSource('flight-credit')) map.removeSource('flight-credit');
    for (const h of handlers) map[h].enable();
    map.setCenterClampedToGround(saved.clamped);
    // Limits come back once the camera is home, so they don't snap it there mid-ride
    const limit = () => setLimits(map, saved.bounds, saved.minZoom);
    onEnd();
    if (instant) return limit();
    const back = { center: saved.center, zoom: saved.zoom, pitch: saved.pitch, bearing: saved.bearing };
    map.easeTo({ ...back, duration: 1500 });
    map.once('moveend', () => { map.setMaxPitch(saved.maxPitch); limit(); });
  };
  return stop;
};
