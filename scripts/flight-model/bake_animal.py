# Bakes a skinned, animated Sketchfab glTF animal into a small .glb for flight mode.
# The mesh keeps its skin (4 joints a vertex); every chosen clip is sampled into whole joint matrices (3x4, float32), so the browser
# blends two sampled poses and skins on the CPU without walking a node hierarchy. Meshes that ride a bone unskinned (the elk's antlers) become a joint of their own.
# Output: y up, facing +z, 1 unit long, feet at 0. scene extras: joints, poses (accessor of all poses' matrices), clips [{name, start, count, duration, stride, loop}].
# usage: bake_animal.py <unzipped model dir> out.glb <clip>...   (the first clip sets the facing and size; it should walk)
#   +Name        a moving loop: its root motion is measured as stride (body lengths a cycle) and taken out
#   +Name=0.8    a moving loop that walks on the spot, with the stride given
#   >Name        played once (transitions), sampled to its last frame
#   Name         a loop that stays put
import sys, json, io, struct, numpy as np
from PIL import Image
src, out, specs = sys.argv[1], sys.argv[2], sys.argv[3:]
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
    anim = next(a for a in g['animations'] if a['name'] == name)
    return [(c['target']['node'], c['target']['path'], acc(anim['samplers'][c['sampler']]['input']).ravel(), acc(anim['samplers'][c['sampler']]['output'])) for c in anim['channels']]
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
skin = g['skins'][0]; joints = skin['joints']; ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
prims, rigid = [], []
for i, n in enumerate(N):
    if 'mesh' not in n: continue
    for p in g['meshes'][n['mesh']]['primitives']:
        a = p['attributes']; pos = acc(a['POSITION']).astype(float)
        if 'skin' in n and 'JOINTS_0' in a:
            j, w = acc(a['JOINTS_0']).astype(int), acc(a['WEIGHTS_0']).astype(float)
        else:  # rides its own node: a joint of its own with the node's world matrix
            rigid.append(i); j = np.zeros((len(pos), 4), int); j[:, 0] = len(joints) + len(rigid) - 1; w = np.zeros((len(pos), 4)); w[:, 0] = 1
        prims.append({'pos': pos, 'nor': acc(a['NORMAL']).astype(float), 'uv': acc(a['TEXCOORD_0']).astype(np.float32), 'idx': acc(p['indices']).ravel(), 'mat': p['material'], 'j': j, 'w': w / w.sum(1, keepdims=True)})
NJ = len(joints) + len(rigid)
assert NJ < 256
def jointmats(chans, t):
    W = worlds(chans, t)
    return np.array([W[j] @ ibm[k] for k, j in enumerate(joints)] + [W[r] for r in rigid])
def skinned(J):
    return np.concatenate([np.einsum('vk,vkij,vj->vi', p['w'], J[p['j']][:, :, :3, :], np.c_[p['pos'], np.ones(len(p['pos']))]) for p in prims])
clips = []
for s in specs:
    kind = s[0] if s[0] in '+>' else ''
    name = s.lstrip('+>'); stride = None
    if '=' in name: name, stride = name.split('=')[0], float(name.split('=')[1])
    ch = channels(name)
    clips.append({'name': name, 'kind': kind, 'stride': stride, 'chans': ch, 'duration': float(max(c[2][-1] for c in ch))})
# Facing and size from the first clip's first pose; forward is its root motion, else the longer axis toward the higher (head) end
c0 = clips[0]
P0 = skinned(jointmats(c0['chans'], 0)); P1 = skinned(jointmats(c0['chans'], c0['duration']))
drift0 = P1.mean(0) - P0.mean(0); drift0[1] = 0
ext = P0.max(0) - P0.min(0)
if np.linalg.norm(drift0) > 0.05 * max(ext[0], ext[2]): fwd = drift0 / np.linalg.norm(drift0)
else:
    ax = 0 if ext[0] > ext[2] else 2; mid = (P0.max(0) + P0.min(0)) / 2
    fwd = np.zeros(3); fwd[ax] = 1 if P0[P0[:, ax] > mid[ax]][:, 1].mean() > P0[P0[:, ax] < mid[ax]][:, 1].mean() else -1
yaw = np.arctan2(fwd[0], fwd[2]); c, s_ = np.cos(-yaw), np.sin(-yaw)
R = np.eye(4); R[:3, :3] = [[c, 0, s_], [0, 1, 0], [-s_, 0, c]]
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
    img = Image.open(f"{src}/{g['images'][g['textures'][tex['index']]['source']]['uri']}"); size = min(TEX, img.width)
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
