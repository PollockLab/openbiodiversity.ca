# Bakes the Sketchfab seaplane glTF into one small .glb for flight mode:
# node transforms flattened, nose turned to +z (glTF forward), metres, centred, the propeller kept as its own node on its hub,
# tangents / extra UV sets / the normal map dropped, textures shrunk and the livery re-lettered
# usage: bake_glb.py <unzipped model dir> livery.png livery_right.png seaplane.glb (the two liveries from reletter.py)
import sys, json, io, struct, numpy as np
from PIL import Image
src, livery, livery_right, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
g = json.load(open(f'{src}/scene.gltf'))
binary = open(f'{src}/scene.bin', 'rb').read()
N = g['nodes']
CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
    stride = bv.get('byteStride', n * dt.itemsize)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(binary, dtype=np.uint8, count=stride * (a['count'] - 1) + n * dt.itemsize, offset=off)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], n * dt.itemsize), strides=(stride, 1)).copy()
    return out.view(dt).reshape(a['count'], n)
def M(n): return np.array(n['matrix'], float).reshape(4, 4).T if 'matrix' in n else np.eye(4)
parent = {c: i for i, n in enumerate(N) for c in n.get('children', [])}
def world(i):
    m = M(N[i])
    while i in parent: i = parent[i]; m = M(N[i]) @ m
    return m
PROP_NODE = 18  # "Cessna172 SeaPlane.006": blades and spinner, hub at the nose
parts = {'body': {}, 'prop': {}}
for i, n in enumerate(N):
    if 'mesh' not in n: continue
    w = world(i); nm = np.linalg.inv(w[:3, :3]).T
    for p in g['meshes'][n['mesh']]['primitives']:
        pos = acc(p['attributes']['POSITION']).astype(float)
        pos = (np.c_[pos, np.ones(len(pos))] @ w.T)[:, :3]
        nor = acc(p['attributes']['NORMAL']).astype(float) @ nm.T
        nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-12
        uv = acc(p['attributes']['TEXCOORD_0']).astype(float)
        idx = acc(p['indices']).ravel().astype(np.int64)
        part = 'prop' if parent.get(i) == PROP_NODE else 'body'
        parts[part].setdefault(p['material'], []).append((pos, nor, uv, idx))
# Frame: nose was -z; turn 180 deg about y so it faces +z, centre on the wing span and length, scale the 44.8-unit span to a 172's 11 m
allpos = np.concatenate([q[0] for d in parts.values() for l in d.values() for q in l])
mn, mx = allpos.min(0), allpos.max(0)
centre = np.array([(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2])
s = 11.0 / (mx[0] - mn[0])
def tf(p): q = (p - centre) * s; return np.c_[-q[:, 0], q[:, 1], -q[:, 2]]
def tn(n): return np.c_[-n[:, 0], n[:, 1], -n[:, 2]]
prop_pos = np.concatenate([q[0] for l in parts['prop'].values() for q in l])
hub_raw = np.array([(prop_pos[:, 0].min() + prop_pos[:, 0].max()) / 2, (prop_pos[:, 1].min() + prop_pos[:, 1].max()) / 2, prop_pos[:, 2].max()])
hub = tf(hub_raw[None])[0]
# --- write the glb ---
blob = bytearray(); views = []; accs = []
def add_view(data, target=None):
    while len(blob) % 4: blob.append(0)
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), **({'target': target} if target else {})})
    blob.extend(data); return len(views) - 1
def add_acc(arr, ctype, kind, target, minmax=False):
    v = add_view(arr.tobytes(), target)
    a = {'bufferView': v, 'componentType': ctype, 'count': len(arr), 'type': kind}
    if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
    accs.append(a); return len(accs) - 1
LIVERY, TEX = 1, 1024
LETTERS = (0, 248, 180, 310)  # px box around the fuselage registration in the livery atlas
right_crop = None
def split_right(P, Nn, U, I):
    # Triangles of the right side's registration (glTF x < 0) move to their own texture: a crop of the livery with the letters mirrored
    global right_crop
    tri = I.reshape(-1, 3); px = U[tri] * TEX
    lo, hi = px.min(1), px.max(1)
    hits = (hi[:, 0] > LETTERS[0]) & (lo[:, 0] < LETTERS[2]) & (hi[:, 1] > LETTERS[1]) & (lo[:, 1] < LETTERS[3]) & (P[tri][:, :, 0].mean(1) < -0.2)
    sel = tri[hits]
    x0, y0 = np.floor(px[hits].reshape(-1, 2).min(0)).astype(int) - 4
    x1, y1 = np.ceil(px[hits].reshape(-1, 2).max(0)).astype(int) + 4
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, TEX), min(y1, TEX)
    right_crop = (x0, y0, x1, y1)
    flat = sel.ravel()
    uv = (U[flat] * TEX - [x0, y0]) / [x1 - x0, y1 - y0]
    right = (P[flat], Nn[flat], uv.astype(np.float32), np.arange(len(flat)), len(flat))
    print('right-side registration:', int(hits.sum()), 'triangles, crop', right_crop)
    return P, Nn, U, tri[~hits].ravel(), right
def prim(P, Nn, U, I, count, mat):
    I = I.reshape(-1, 3)[:, [0, 2, 1]].ravel()
    it = (np.uint16, 5123) if count < 65536 else (np.uint32, 5125)
    return {'attributes': {'POSITION': add_acc(P.astype(np.float32), 5126, 'VEC3', 34962, True), 'NORMAL': add_acc(Nn.astype(np.float32), 5126, 'VEC3', 34962), 'TEXCOORD_0': add_acc(U, 5126, 'VEC2', 34962)},
            'indices': add_acc(I.astype(it[0]), it[1], 'SCALAR', 34963), 'material': mat}
meshes = []
for part in ('body', 'prop'):
    prims = []
    for mat, items in sorted(parts[part].items()):
        P, Nn, U, I, base = [], [], [], [], 0
        for pos, nor, uv, idx in items:
            P.append(tf(pos)); Nn.append(tn(nor)); U.append(uv); I.append(idx + base); base += len(pos)
        P = np.concatenate(P).astype(np.float32)
        if part == 'prop': P = P - hub.astype(np.float32)
        Nn = np.concatenate(Nn).astype(np.float32); U = np.concatenate(U).astype(np.float32); I = np.concatenate(I)
        # mirroring x flips winding; keep faces counter-clockwise
        I = I.reshape(-1, 3)[:, [0, 2, 1]].ravel()
        if part == 'body' and mat == LIVERY:
            P, Nn, U, I, right = split_right(P, Nn, U, I)
            prims.append(prim(*right, len(g['materials'])))
        it = (np.uint16, 5123) if base < 65536 else (np.uint32, 5125)
        prims.append({'attributes': {'POSITION': add_acc(P, 5126, 'VEC3', 34962, True), 'NORMAL': add_acc(Nn, 5126, 'VEC3', 34962), 'TEXCOORD_0': add_acc(U, 5126, 'VEC2', 34962)},
                      'indices': add_acc(I.astype(it[0]), it[1], 'SCALAR', 34963), 'material': mat})
    meshes.append({'name': part, 'primitives': prims})
def jpeg(img, size, q=86):
    b = io.BytesIO(); img.convert('RGB').resize((size, size), Image.LANCZOS).save(b, 'JPEG', quality=q, optimize=True, progressive=False); return b.getvalue(), 'image/jpeg'
def png(img, size):
    b = io.BytesIO(); img.convert('RGB').resize((size, size), Image.LANCZOS).save(b, 'PNG', optimize=True); return b.getvalue(), 'image/png'
T = f'{src}/textures/'
def crop(img, box):
    b = io.BytesIO(); c = img.convert('RGB').resize((TEX, TEX), Image.LANCZOS).crop(box)
    # a power of two keeps mipmaps working on WebGL 1
    c.resize((256, 128), Image.LANCZOS).save(b, 'JPEG', quality=90); return b.getvalue(), 'image/jpeg'
imgs = [jpeg(Image.open(T + 'Seat1Mtl_baseColor.png'), 128), jpeg(Image.open(livery), TEX), png(Image.open(T + 'Meshpart8Mtl_baseColor.png'), 4), jpeg(Image.open(T + '11Mtl_baseColor.png'), 256), crop(Image.open(livery_right), right_crop)]
images = []
for data, mime in imgs: images.append({'bufferView': add_view(data), 'mimeType': mime})
mats = []
for m in g['materials']:
    tex = {0: 0, 2: 1, 3: 2, 4: 3}[m['pbrMetallicRoughness']['baseColorTexture']['index']]
    pbr = {'baseColorTexture': {'index': tex}, 'metallicFactor': 0.0}
    if 'baseColorFactor' in m['pbrMetallicRoughness']: pbr['baseColorFactor'] = m['pbrMetallicRoughness']['baseColorFactor']
    mats.append({'name': m['name'], 'doubleSided': True, 'pbrMetallicRoughness': pbr, **({'alphaMode': 'BLEND'} if m.get('alphaMode') == 'BLEND' else {})})
mats.append({**mats[LIVERY], 'name': 'LiveryRightRegistration', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 4}, 'metallicFactor': 0.0}})
while len(blob) % 4: blob.append(0)
doc = {'asset': {'version': '2.0', 'generator': 'openbiodiversity bake_glb.py', 'copyright': 'SeaPlane Cessna 172 by KOG_THORNS (https://sketchfab.com/ioai25312), CC-BY-4.0; registration repainted QBL'},
       'scene': 0, 'scenes': [{'nodes': [0, 1]}],
       'nodes': [{'name': 'body', 'mesh': 0}, {'name': 'propeller', 'mesh': 1, 'translation': hub.tolist()}],
       'meshes': meshes, 'materials': mats, 'textures': [{'sampler': 0, 'source': i} for i in range(len(images))], 'images': images,
       'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
       'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
js = json.dumps(doc, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)
tris = sum(accs[p['indices']]['count'] // 3 for m in meshes for p in m['primitives'])
print('span m', round((mx[0]-mn[0])*s, 2), 'length m', round((mx[2]-mn[2])*s, 2), 'height m', round((mx[1]-mn[1])*s, 2), 'hub', np.round(hub, 3).tolist(), 'tris', tris, 'bytes', 12 + 8 + len(js) + 8 + len(blob), 'images', [len(d) for d, _ in imgs])
