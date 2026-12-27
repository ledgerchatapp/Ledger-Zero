#!/usr/bin/env python3
"""Builds the Zero voice model: 25 languages, 4-bit download, 8-bit speed.

NVIDIA Parakeet TDT 0.6B v3 (CC-BY-4.0), as exported by sherpa-onnx, goes in. Out come:
  graph4.N.onnx + weights.q4   light mode: runs straight from the 4-bit weights
  graph8.N.onnx                fast mode: runs from 8-bit weights that the phone derives from weights.q4 when it installs
  (each graph is cut into parts that are loaded one after another, so the whole model is never in memory twice)
  decoder.onnx, joiner.onnx, tokens.txt, manifest.json, and weights.q4 cut into gzip parts for any static host

What is ours: the block-scale search in pack4, the cut of the position table, shipping one set of weights for both modes, and the cut into parts.
Needs: pip install numpy onnx. Usage: build_model.py SOURCE_DIR OUT_DIR [--block 64]
"""
import argparse, gzip, hashlib, json, os, shutil
import numpy as np, onnx
from onnx import helper, numpy_helper, TensorProto

GRID = np.linspace(0.62, 1.04, 22, dtype=np.float32)
MAX_FRAMES = 1024         # encoder frames of 80 ms: 81 s. The app never sends more than 80 s at once.
PART = 24 << 20

def pack4(w, bs):
    """w is [K, N], used as x @ w. Each block of `bs` weights gets the scale that loses least (squared error)."""
    K, N = w.shape; nb = -(-K // bs)
    x = np.zeros((N, nb * bs), np.float32); x[:, :K] = w.T; x = x.reshape(N, nb, bs)
    ext = np.take_along_axis(x, np.abs(x).argmax(-1)[..., None], -1)[..., 0]
    base = np.where(ext == 0, 1.0, ext / -8.0).astype(np.float32)
    best_e = np.full((N, nb), np.inf, np.float32); best_q = np.zeros(x.shape, np.int8); best_s = base.copy()
    for f in GRID:
        s = base * f
        for _ in range(2):
            q = np.clip(np.rint(x / s[..., None]), -8, 7); den = (q * q).sum(-1); num = (x * q).sum(-1)
            s = np.where((den > 0) & (num != 0), num / np.maximum(den, 1e-9), s).astype(np.float32)
        q = np.clip(np.rint(x / s[..., None]), -8, 7); e = ((x - q * s[..., None]) ** 2).sum(-1); m = e < best_e
        best_e[m] = e[m]; best_s[m] = s[m]; best_q[m] = q[m].astype(np.int8)
    u = (best_q + 8).astype(np.uint8).reshape(N, nb, bs // 2, 2)
    return (u[..., 0] | (u[..., 1] << 4)).astype(np.uint8), best_s, float(best_e.sum() / max((x ** 2).sum(), 1e-9))

def external(name, dtype, dims, file, offset, length):
    t = TensorProto(name=name, data_type=dtype, dims=dims, data_location=TensorProto.EXTERNAL)
    for k, v in (('location', file), ('offset', str(offset)), ('length', str(length))): t.external_data.add(key=k, value=v)
    return t

def layer(n):
    k = n.name.split('/')[1] if n.name.startswith('/layers.') else ''
    return int(k[7:]) if k else -1

def layers_of(m):
    """Finds each big weight in an int8 (dynamic) or float encoder: (node to replace, input, weight as x @ w, bias, output, is_conv, nodes to drop)."""
    g = m.graph; init = {i.name: i for i in g.initializer}; prod = {o: n for n in g.node for o in n.output}; cons = {}
    for n in g.node:
        for i in n.input: cons.setdefault(i, []).append(n)
    arr = lambda k: numpy_helper.to_array(init[k])
    for n in sorted(g.node, key=layer):                                  # layer by layer, so each part of the app's graph is one run of the file
        if len(n.input) < 2 or n.input[1] not in init: continue
        d = list(init[n.input[1]].dims)
        if n.op_type == 'MatMul' and len(d) == 2 and np.prod(d) > 4096: yield n, n.input[0], arr(n.input[1]).astype(np.float32), None, n.output[0], False, []
        elif n.op_type == 'Conv' and len(d) == 3 and d[2] == 1 and d[1] > 1: yield n, n.input[0], arr(n.input[1])[:, :, 0].T.astype(np.float32), (n.input[2] if len(n.input) > 2 else None), n.output[0], True, []
        elif n.op_type in ('MatMulInteger', 'ConvInteger') and d and prod[n.input[0]].op_type == 'DynamicQuantizeLinear':
            conv = n.op_type == 'ConvInteger'
            if conv and (len(d) != 3 or d[2] != 1): continue
            chain = [n]
            while chain[-1].op_type != 'Mul': chain.append(cons[chain[-1].output[0]][0])
            mul = chain[-1]; scale = prod[next(i for i in mul.input if i != chain[-2].output[0])]
            zp = arr(n.input[3]).astype(np.int32) if len(n.input) > 3 and n.input[3] else 0
            w = (arr(n.input[1]).astype(np.int32) - zp).astype(np.float32) * next(arr(i) for i in scale.input if i in init).astype(np.float32)
            yield mul, prod[n.input[0]].input[0], (w[:, :, 0].T if conv else w), None, mul.output[0], conv, chain[:-1]

def rebuild(m, found, make):
    m = onnx.ModelProto.FromString(m); g = m.graph; by = {n.name: n for n in g.node}; repl = {}; drop = set(); extra = []
    for name, x, bias, out, conv, gone, i in found:
        a, b, c = f'{name}_a', f'{name}_b', f'{name}_c'; nodes = []
        if conv: nodes.append(helper.make_node('Transpose', [x], [a], a + '_n', perm=[0, 2, 1])); x = a
        last = b if (conv or bias) else out
        ns, ts = make(i, x, last, name); nodes += ns; extra += ts
        if bias: nodes.append(helper.make_node('Add', [b, bias], [c], c + '_n')); last = c
        if conv: nodes.append(helper.make_node('Transpose', [last], [out], name + '_t2', perm=[0, 2, 1]))
        elif bias: nodes[-1].output[0] = out
        repl[name] = nodes; drop.update(gone)
    nodes = []
    for n in g.node:
        if n.name in repl: nodes += repl[n.name]
        elif n.name not in drop: nodes.append(n)
    while True:
        used = {i for n in nodes for i in n.input} | {o.name for o in g.output}; live = [n for n in nodes if any(o in used for o in n.output)]
        if len(live) == len(nodes): break
        nodes = live
    del g.node[:]; g.node.extend(nodes); keep = [i for i in g.initializer if i.name in used]; del g.initializer[:]; g.initializer.extend(keep + extra)
    done = 0
    for n in g.node:                                                    # the position table, same numbers, only the part we use
        if n.op_type != 'Constant': continue
        v = numpy_helper.to_array(n.attribute[0].t)
        if v.ndim == 3 and v.shape[:2] == (1, 9999): n.attribute[0].t.CopyFrom(numpy_helper.from_array(v[:, 5000 - MAX_FRAMES:5000 + MAX_FRAMES - 1].copy())); done += 1
        elif n.name in ('/pos_enc/Constant', '/pos_enc/Constant_1') and v.size == 1 and int(v) == 5000: n.attribute[0].t.CopyFrom(numpy_helper.from_array(np.array(MAX_FRAMES, v.dtype).reshape(v.shape))); done += 1
    assert done == 3, 'position table not found'
    if not any(o.domain == 'com.microsoft' for o in m.opset_import): m.opset_import.append(helper.make_opsetid('com.microsoft', 1))
    return m

def split(m, types, n):
    """Cuts the encoder into `n` runs of layers. The app loads one, frees its bytes, and goes on: the memory peak is one part, not the model."""
    g = m.graph; nodes = list(g.node); init = {i.name: i for i in g.initializer}; const = {x.output[0]: x for x in nodes if x.op_type == 'Constant'}; nodes = [x for x in nodes if x.op_type != 'Constant']; L = 1 + max(map(layer, nodes))
    made = {}; parts = []; final = {o.name for o in g.output}; vi = {v.name: v for v in list(g.input) + list(g.output)}; chunks = [[] for _ in range(n)]
    for x in nodes:                                                     # a layer goes to its part; anything else goes as early as its inputs allow
        need = max([made.get(i, 0) for i in x.input], default=0); k = layer(x) * n // L if layer(x) >= 0 else need
        assert k >= need, x.name
        chunks[k].append(x); made.update((o, k) for o in x.output)
    for k, ch in enumerate(chunks):
        used = {i for x in ch for i in x.input if i}; later = {i for c in chunks[k + 1:] for x in c for i in x.input}
        ins = sorted(i for i in used if i not in init and i not in const and made.get(i) != k); outs = sorted(o for o in made if made[o] == k and (o in later or o in final))
        ts = [onnx.TensorProto.FromString(init[i].SerializeToString()) for i in sorted(used) if i in init]; ext = [t for t in ts if t.external_data]; ends = []
        for t in ext: d = {e.key: int(e.value) for e in t.external_data if e.key != 'location'}; ends.append((d['offset'], d['offset'] + d['length']))
        lo, hi = min(a for a, _ in ends), max(b for _, b in ends)
        for t in ext:
            for e in t.external_data:
                if e.key == 'offset': e.value = str(int(e.value) - lo)
                if e.key == 'location': e.value = 'weights'
        value = lambda v: vi[v] if v in vi else helper.make_tensor_value_info(v, types[v], None)
        graph = helper.make_graph([const[i] for i in sorted(used) if i in const] + ch, f'part{k}', [value(i) for i in ins], [value(o) for o in outs], ts)
        parts.append((helper.make_model(graph, opset_imports=m.opset_import, ir_version=m.ir_version), lo, hi))
    return parts

def main():
    p = argparse.ArgumentParser(); p.add_argument('src'); p.add_argument('out'); p.add_argument('--block', type=int, default=64); p.add_argument('--parts', type=int, default=6); a = p.parse_args(); bs = a.block
    os.makedirs(a.out, exist_ok=True); o = lambda f: os.path.join(a.out, f); s = lambda f: os.path.join(a.src, f)
    enc = next(f for f in ('encoder.int8.onnx', 'encoder.onnx') if os.path.exists(s(f)))
    m = onnx.load(s(enc)); layers = []; found = []; err = tot = 0; off8 = 0
    with open(o('weights.q4'), 'wb') as f:
        for node, x, w, bias, out, conv, gone in layers_of(m):
            K, N = w.shape; q, sc, e = pack4(w, bs); err += e * w.size; tot += w.size
            i = len(layers); q_at = f.tell(); f.write(q.tobytes()); s_at = f.tell(); f.write(sc.astype('<f4').tobytes())
            layers.append(dict(k=K, n=N, q=q_at, s=s_at, w8=off8, s8=off8 + K * N)); off8 += K * N + 4 * N; off8 += -off8 % 64
            found.append((node.name, x, bias, out, conv, [g.name for g in gone], i))
    raw = m.SerializeToString() if m.ByteSize() < 2**31 else None
    if raw is None: raise SystemExit('source graph too large')
    def light(i, x, y, name):
        l = layers[i]; nb = -(-l['k'] // bs); q, sc = name + '_q4', name + '_s4'
        return ([helper.make_node('MatMulNBits', [x, q, sc], [y], name + '_nb', domain='com.microsoft', K=l['k'], N=l['n'], bits=4, block_size=bs, accuracy_level=4)],
                [external(q, TensorProto.UINT8, [l['n'], nb, bs // 2], 'weights.q4', l['q'], l['n'] * nb * bs // 2), external(sc, TensorProto.FLOAT, [l['n'], nb], 'weights.q4', l['s'], 4 * l['n'] * nb)])
    def fast(i, x, y, name):
        l = layers[i]; t = lambda k: f'{name}_{k}'; mk = helper.make_node
        return ([mk('DynamicQuantizeLinear', [x], [t('xq'), t('xs'), t('xz')], t('dql')), mk('MatMulInteger', [t('xq'), t('w8'), t('xz')], [t('i')], t('mmi')),
                 mk('Cast', [t('i')], [t('f')], t('cast'), to=TensorProto.FLOAT), mk('Mul', [t('xs'), t('s8')], [t('sc')], t('mul1')), mk('Mul', [t('f'), t('sc')], [y], t('mul2'))],
                [external(t('w8'), TensorProto.INT8, [l['k'], l['n']], 'weights.q8', l['w8'], l['k'] * l['n']), external(t('s8'), TensorProto.FLOAT, [l['n']], 'weights.q8', l['s8'], 4 * l['n'])])
    types = {v.name: v.type.tensor_type.elem_type for v in onnx.shape_inference.infer_shapes(onnx.ModelProto.FromString(raw)).graph.value_info}
    ranges = {}
    for name, make in (('graph4', light), ('graph8', fast)):
        for k, (part, lo, hi) in enumerate(split(rebuild(raw, found, make), types, a.parts)):
            open(o(f'{name}.{k}.onnx'), 'wb').write(part.SerializeToString()); ranges.setdefault(name, []).append([lo, hi])
    for f in ('decoder', 'joiner'): shutil.copy(next(s(x) for x in (f + '.int8.onnx', f + '.onnx') if os.path.exists(s(x))), o(f + '.onnx'))
    shutil.copy(s('tokens.txt'), o('tokens.txt'))
    meta = {p.key: p.value for p in m.metadata_props}; files = []
    for name in (*(f'{g}.{k}.onnx' for g in ('graph4', 'graph8') for k in range(a.parts)), 'decoder.onnx', 'joiner.onnx', 'tokens.txt', 'weights.q4'):
        parts = []
        with open(o(name), 'rb') as f:
            k = 0
            while (b := f.read(PART)):
                z = gzip.compress(b, 9, mtime=0); pn = f'{name}.{k:02d}.gz'; open(o(pn), 'wb').write(z); parts.append(dict(file=pn, bytes=len(z), raw=len(b), sha256=hashlib.sha256(b).hexdigest())); k += 1
        files.append(dict(name=name, bytes=os.path.getsize(o(name)), parts=parts))
    dl = sum(p['bytes'] for f in files for p in f['parts'])
    json.dump(dict(name='zero-voice-25', version=1, base='nvidia/parakeet-tdt-0.6b-v3 (CC-BY-4.0), exported by sherpa-onnx', download=dl, block=bs, mels=int(meta.get('feat_dim', 80)),
                   predLayers=int(meta['pred_rnn_layers']), predHidden=int(meta['pred_hidden']), durations=5, q8bytes=off8, layers=layers, parts=ranges, files=files), open(o('manifest.json'), 'w'))
    print(f'{len(layers)} layers, {tot/1e6:.0f}M weights, relative error {err/tot:.4f}. Download {dl/1e6:.0f} MB, 4-bit weights {os.path.getsize(o("weights.q4"))/1e6:.0f} MB, 8-bit on the phone {off8/1e6:.0f} MB')

main()
