# Bakes a skinned, animated Sketchfab glTF animal into a small .glb for flight mode.
# The mesh keeps its skin (4 joints a vertex); every chosen clip is sampled into whole joint matrices (3x4, float32), so the browser
# blends two sampled poses and skins on the CPU without walking a node hierarchy. Meshes that ride a bone unskinned (the elk's antlers) become a joint of their own.
# Output: y up, facing +z, 1 unit long, feet at 0. scene extras: joints, poses (accessor of all poses' matrices), clips [{name, start, count, duration, stride, loop}].
# usage: bake_animal.py <unzipped model dir> out.glb <clip>...   (the first clip sets the facing and size; it should walk)
#   +Name        a moving loop: its root motion is measured as stride (body lengths a cycle) and taken out
#   +Name=0.8    a moving loop that walks on the spot, with the stride given
#   >Name        played once (transitions), sampled to its last frame
#   Name         a loop that stays put
#   Name@0:0.375 only this stretch of a long clip, in seconds (one wingbeat of the hummingbird's 19 s take)
#   --flip       turn it round, for a clip whose root motion runs tail first (the rattlesnake's)
#   --turn=90    turn it this many degrees about the vertical, where the guess at its facing is wrong (birds with spread wings)
#   --tilt=x:90,y:90  then rotate about these axes in turn (degrees; x right, y up, z forward), for a model posed on its side or upright (the bat, the frog)
#   --drop=Object_9  leave out these mesh nodes (comma separated), for a part with a broken bind (the squirrel's eyes)
#   --cell=0.004 thin out a dense mesh: merge vertices within this share of the model's size (keeping UV seams), for scanned models
import sys, json, io, struct, numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
specs = [a for a in sys.argv[3:] if not a.startswith('--')]
DROP = next((a.split('=')[1].split(',') for a in sys.argv[3:] if a.startswith('--drop=')), [])
CELL = next((float(a.split('=')[1]) for a in sys.argv[3:] if a.startswith('--cell=')), 0)
TEX = 512
g = json.load(open(f'{src}/scene.gltf'))
binary = open(f'{src}/scene.bin', 'rb').read()
N = g['nodes']
CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8, 5122: np.int16, 5120: np.int8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    n = NC[a['type']]; dt = np.dtype(CT[a['componentType']])
    stride = bv.get('byteStride', n * dt.itemsize)
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(binary, dtype=np.uint8, count=stride * (a['count'] - 1) + n * dt.itemsize, offset=off)
    v = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], n * dt.itemsize), strides=(stride, 1)).copy().view(dt).reshape(a['count'], n)
    if a.get('normalized') and dt.kind in 'ui': v = v.astype(np.float32) / np.iinfo(dt).max
    return v
def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def trs(t, r, s):
    m = np.eye(4); m[:3, :3] = quat_mat(r) * s; m[:3, 3] = t; return m
base = []
for n in N:
    if 'matrix' in n: base.append(('m', np.array(n['matrix'], float).reshape(4, 4).T))
    else: base.append(('trs', [np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float), np.array(n.get('scale', [1, 1, 1]), float)]))
parent = {c: i for i, n in enumerate(N) for c in n.get('children', [])}
def sample(times, vals, t, path):
    if t <= times[0]: return vals[0]
    if t >= times[-1]: return vals[-1]
    i = np.searchsorted(times, t) - 1; f = (t - times[i]) / (times[i + 1] - times[i])
    a, b = vals[i], vals[i + 1]
    if path == 'rotation':
        if np.dot(a, b) < 0: b = -b
        q = a * (1 - f) + b * f; return q / np.linalg.norm(q)
    return a * (1 - f) + b * f
def channels(name):
    if not g.get('animations'): return []  # a model with no animation at all (the armadillo) bakes as one still pose, whatever the clip is called
    anim = next(a for a in g['animations'] if a['name'] == name)
    return [(c['target']['node'], c['target']['path'], acc(anim['samplers'][c['sampler']]['input']).ravel(), acc(anim['samplers'][c['sampler']]['output'])) for c in anim['channels'] if c['target']['path'] != 'weights']  # morph weights (blinks) are dropped
def worlds(chans, t):
    local = [v if kind == 'm' else list(v) for kind, v in base]
    for node, path, times, vals in chans:
        if base[node][0] == 'm': continue
        local[node][{'translation': 0, 'rotation': 1, 'scale': 2}[path]] = sample(times, vals, t, path)
    mats = [v if base[i][0] == 'm' else trs(*v) for i, v in enumerate(local)]
    W = [None] * len(N)
    def w(i):
        if W[i] is None: W[i] = mats[i] if i not in parent else w(parent[i]) @ mats[i]
        return W[i]
    return [w(i) for i in range(len(N))]
# Models without a skeleton (animated by morph targets, which are dropped) keep their node animation as rigid joints
skin = (g.get('skins') or [{'joints': []}])[0]; joints = skin['joints']
ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1) if joints else np.zeros((0, 4, 4))
prims, rigid = [], []
for i, n in enumerate(N):
    if 'mesh' not in n or n.get('name') in DROP: continue
    for p in g['meshes'][n['mesh']]['primitives']:
        a = p['attributes']; pos = acc(a['POSITION']).astype(float)
        if 'skin' in n and 'JOINTS_0' in a:
            j, w = acc(a['JOINTS_0']).astype(int), acc(a['WEIGHTS_0']).astype(float)
        else:  # rides its own node: a joint of its own with the node's world matrix
            rigid.append(i); j = np.zeros((len(pos), 4), int); j[:, 0] = len(joints) + len(rigid) - 1; w = np.zeros((len(pos), 4)); w[:, 0] = 1
        prims.append({'pos': pos, 'nor': acc(a['NORMAL']).astype(float), 'uv': acc(a['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in a else np.zeros((len(pos), 2), np.float32), 'idx': acc(p['indices']).ravel() if 'indices' in p else np.arange(len(pos)), 'mat': p['material'], 'j': j, 'w': w / w.sum(1, keepdims=True)})
# Vertex clustering: one vertex per (grid cell, UV patch), triangles that collapse are dropped
def thin(p, size):
    key = np.c_[np.floor(p['pos'] / size).astype(np.int64), np.floor(p['uv'] * 48).astype(np.int64)]
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel(); cnt = np.bincount(inv)
    avg = lambda a: np.stack([np.bincount(inv, a[:, k]) for k in range(a.shape[1])], 1) / cnt[:, None]
    nor = avg(p['nor']); nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-12
    tri = inv[p['idx']].reshape(-1, 3)
    tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]
    tri = tri[np.sort(np.unique(np.sort(tri, 1), axis=0, return_index=True)[1])]  # one copy of each triangle
    return {**p, 'pos': avg(p['pos']), 'nor': nor, 'uv': avg(p['uv']).astype(np.float32), 'j': p['j'][first], 'w': p['w'][first], 'idx': tri.ravel()}
if CELL:
    allpos = np.concatenate([p['pos'] for p in prims]); size = CELL * (allpos.max(0) - allpos.min(0)).max()
    before = sum(len(p['idx']) for p in prims) // 3
    prims = [thin(p, size) for p in prims]
    print(f'  thinned {before} -> {sum(len(p["idx"]) for p in prims) // 3} triangles')
# Only joints that move some vertex are kept (face rigs can run to hundreds), renumbered so a vertex's joints fit a byte
used = np.unique(np.concatenate([p['j'][p['w'] > 0] for p in prims]))
renum = np.zeros(len(joints) + len(rigid), int); renum[used] = np.arange(len(used))
prims = [{**p, 'j': renum[p['j']]} for p in prims]
NJ = len(used)
assert NJ < 256, f'{NJ} joints'
def jointmats(chans, t):
    W = worlds(chans, t)
    return np.array([W[j] @ ibm[k] for k, j in enumerate(joints)] + [W[r] for r in rigid])[used]
def skinned(J):
    return np.concatenate([np.einsum('vk,vkij,vj->vi', p['w'], J[p['j']][:, :, :3, :], np.c_[p['pos'], np.ones(len(p['pos']))]) for p in prims])
clips = []
for s in specs:
    kind = s[0] if s[0] in '+>' else ''
    name = s.lstrip('+>'); stride = None; window = None
    if '=' in name: name, stride = name.split('=')[0], float(name.split('=')[1])
    if '@' in name: name, window = name.split('@')[0], [float(x) for x in name.split('@')[1].split(':')]
    ch = channels(name)
    if window: ch = [(node, path, times - window[0], vals) for node, path, times, vals in ch]  # sample() holds the ends, so shifting is enough
    clips.append({'name': name, 'kind': kind, 'stride': stride, 'chans': ch, 'duration': window[1] - window[0] if window else float(max(c[2][-1] for c in ch)) if ch else 1.0})  # a clip of morphs only bakes as one still pose
# Facing and size from the first clip's first pose; forward is its root motion, else the longer axis toward the higher (head) end
c0 = clips[0]
P0 = skinned(jointmats(c0['chans'], 0)); P1 = skinned(jointmats(c0['chans'], c0['duration']))
drift0 = P1.mean(0) - P0.mean(0); drift0[1] = 0
ext = P0.max(0) - P0.min(0)
if np.linalg.norm(drift0) > 0.05 * max(ext[0], ext[2]): fwd = drift0 / np.linalg.norm(drift0)
else:
    ax = 0 if ext[0] > ext[2] else 2; mid = (P0.max(0) + P0.min(0)) / 2
    fwd = np.zeros(3); fwd[ax] = 1 if P0[P0[:, ax] > mid[ax]][:, 1].mean() > P0[P0[:, ax] < mid[ax]][:, 1].mean() else -1
if '--flip' in sys.argv: fwd = -fwd
turn = next((float(a.split('=')[1]) for a in sys.argv[3:] if a.startswith('--turn=')), 0) * np.pi / 180
fwd = np.array([fwd[0] * np.cos(turn) + fwd[2] * np.sin(turn), 0, -fwd[0] * np.sin(turn) + fwd[2] * np.cos(turn)])
yaw = np.arctan2(fwd[0], fwd[2]); c, s_ = np.cos(-yaw), np.sin(-yaw)
R = np.eye(4); R[:3, :3] = [[c, 0, s_], [0, 1, 0], [-s_, 0, c]]
for step in next((a.split('=')[1].split(',') for a in sys.argv[3:] if a.startswith('--tilt=')), []):
    ax, deg = step.split(':'); t = float(deg) * np.pi / 180; ct, st = np.cos(t), np.sin(t); E = np.eye(4)
    E[:3, :3] = {'x': [[1, 0, 0], [0, ct, -st], [0, st, ct]], 'y': [[ct, 0, st], [0, 1, 0], [-st, 0, ct]], 'z': [[ct, -st, 0], [st, ct, 0], [0, 0, 1]]}[ax]
    R = E @ R
Q = (P0 @ R[:3, :3].T); lo, hi = Q.min(0), Q.max(0); length = hi[2] - lo[2]
A = np.diag([1 / length] * 3 + [1]) @ np.array([[1, 0, 0, -(lo[0] + hi[0]) / 2], [0, 1, 0, -lo[1]], [0, 0, 1, -(lo[2] + hi[2]) / 2], [0, 0, 0, 1]]) @ R
poses, meta = [], []
for cl in clips:
    dur, loop = cl['duration'], cl['kind'] != '>'
    rate = 15 if dur <= 2 else 6  # slow idles need fewer poses
    count = max(4, round(dur * rate))
    ts = [dur * k / count for k in range(count)] + ([] if loop else [dur])
    drift = np.zeros(3)
    if cl['kind'] == '+':
        a, b = skinned(jointmats(cl['chans'], 0)).mean(0), skinned(jointmats(cl['chans'], dur)).mean(0); drift = b - a; drift[1] = 0
    stride = cl['stride'] if cl['stride'] is not None else (float(np.linalg.norm(drift) / length) if cl['kind'] == '+' else 0.0)
    meta.append({'name': cl['name'], 'start': len(poses), 'count': len(ts), 'duration': dur, 'stride': round(stride, 4), 'loop': loop})
    for t in ts:
        T = np.eye(4); T[:3, 3] = -drift * t / dur
        poses.append(np.einsum('ij,kjl->kil', A @ T, jointmats(cl['chans'], t))[:, :3, :].transpose(0, 2, 1).reshape(NJ, 12))  # 4 columns of 3
    print(f"  {cl['name']}: {dur:.2f}s, {len(ts)} poses, stride {stride:.3f}{'' if loop else ', once'}")
poses = np.array(poses, np.float32)
# --- glb ---
blob = bytearray(); views = []; accs = []
def add_view(data, target=None):
    while len(blob) % 4: blob.append(0)
    views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), **({'target': target} if target else {})}); blob.extend(data); return len(views) - 1
def add_acc(arr, ctype, kind, target=34962, normalized=False):
    a = {'bufferView': add_view(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': kind}
    if normalized: a['normalized'] = True
    accs.append(a); return len(accs) - 1
meshprims = []
for p in prims:
    order = np.argsort(-p['w'], 1); w = np.take_along_axis(p['w'], order, 1); j = np.take_along_axis(p['j'], order, 1)
    qw = np.round(w * 255).astype(int); qw[:, 0] += 255 - qw.sum(1)  # weights sum to exactly 255
    qn = np.c_[np.round(p['nor'] * 127).astype(np.int8), np.zeros(len(p['nor']), np.int8)]
    it = (np.uint16, 5123) if len(p['pos']) < 65536 else (np.uint32, 5125)
    meshprims.append({'attributes': {'POSITION': add_acc(p['pos'].astype(np.float32), 5126, 'VEC3'), 'NORMAL': add_acc(qn, 5120, 'VEC4', normalized=True), 'TEXCOORD_0': add_acc(p['uv'], 5126, 'VEC2'),
                                     'JOINTS_0': add_acc(j.astype(np.uint8), 5121, 'VEC4'), 'WEIGHTS_0': add_acc(qw.astype(np.uint8), 5121, 'VEC4', normalized=True)},
                      'indices': add_acc(p['idx'].astype(it[0]), it[1], 'SCALAR', 34963), 'material': p['mat']})
accs.append({'bufferView': add_view(poses.tobytes()), 'componentType': 5126, 'count': poses.size, 'type': 'SCALAR'}); pose_acc = len(accs) - 1
images, mats = [], []
for m in g['materials']:
    sg = m.get('extensions', {}).get('KHR_materials_pbrSpecularGlossiness', {})
    tex = sg.get('diffuseTexture') or m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
    if tex: img = Image.open(f"{src}/{g['images'][g['textures'][tex['index']]['source']]['uri']}")
    else:  # an untextured part (eyes, claws): a 4 px swatch of its colour
        c = sg.get('diffuseFactor') or m.get('pbrMetallicRoughness', {}).get('baseColorFactor') or [0.5, 0.5, 0.5, 1]
        img = Image.new('RGB', (4, 4), tuple(int(255 * min(1, max(0, v)) ** (1 / 2.2)) for v in c[:3]))
    size = min(TEX, img.width)
    b = io.BytesIO(); img.convert('RGB').resize((size, size), Image.LANCZOS).save(b, 'JPEG', quality=85, optimize=True)
    images.append({'bufferView': add_view(b.getvalue()), 'mimeType': 'image/jpeg'})
    mats.append({'name': m.get('name', ''), 'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': len(images) - 1}, 'metallicFactor': 0.0}})
while len(blob) % 4: blob.append(0)
lic = open(f'{src}/license.txt').read()
doc = {'asset': {'version': '2.0', 'generator': 'openbiodiversity bake_animal.py', 'copyright': ' '.join(l.strip() for l in lic.splitlines() if l.startswith('* ') and ('title' in l or 'author' in l or 'license type' in l))},
       'scene': 0, 'scenes': [{'nodes': [0], 'extras': {'joints': NJ, 'poses': pose_acc, 'clips': meta}}],
       'nodes': [{'name': 'animal', 'mesh': 0}], 'meshes': [{'primitives': meshprims}], 'materials': mats,
       'textures': [{'sampler': 0, 'source': i} for i in range(len(images))], 'images': images,
       'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
js = json.dumps(doc, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
with open(out, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(blob), 0x004E4942)); f.write(blob)
print(out.split('/')[-1], 'verts', sum(len(p['pos']) for p in prims), 'joints', NJ, 'poses', len(poses), 'bytes', 28 + len(js) + len(blob))
