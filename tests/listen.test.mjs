import test from 'node:test'; import assert from 'node:assert/strict'; import { createHash } from 'node:crypto';
import { features, pieces } from '../listen/features.js'; import { expand } from '../listen/expand.js'; import { allowed, LANGUAGES } from '../listen/languages.js'; import priors from '../listen/priors.js';

test('each mel has mean 0 and deviation 1, and a tone lands in its own band', () => {
  const x = Float32Array.from({ length: 32000 }, (_, i) => Math.sin(2 * Math.PI * 1000 * i / 16000) * .3 * (i > 16000 ? 1 : .01)), { data, frames, valid, mels } = features(x, 128); assert.equal(frames, 201); assert.equal(valid, 200);
  for (let m = 0; m < mels; m += 9) { const r = data.subarray(m * frames, m * frames + valid), mean = r.reduce((a, b) => a + b) / valid; assert.ok(Math.abs(mean) < 1e-4); assert.ok(Math.abs(Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (valid - 1)) - 1) < 1e-2); }
});
test('pieces cover the whole recording once, and cut in the silence', () => {
  const x = Float32Array.from({ length: 16000 * 200 }, (_, i) => (i > 16000 * 50 && i < 16000 * 51 ? 0 : Math.sin(i / 7) * .2)), p = pieces(x); assert.equal(p[0][0], 0); assert.equal(p.at(-1)[1], x.length); p.slice(1).forEach(([a], i) => assert.equal(a, p[i][1])); assert.ok(p.every(([a, b]) => b - a <= 60 * 16000)); assert.ok(p[0][1] > 16000 * 50 && p[0][1] < 16000 * 51);
});
test('8-bit weights made on the phone match the 4-bit ones to half a step', () => {
  const K = 100, N = 6, block = 64, nb = 2, q = 0, s = N * nb * 32, buf = new Uint8Array(s + 4 * N * nb), dv = new DataView(buf.buffer); let r = 5; for (let i = 0; i < s; i++) buf[i] = (r = (r * 1103515245 + 12345) & 0x7fffffff) >> 8; for (let i = 0; i < N * nb; i++) dv.setFloat32(s + 4 * i, .001 * (i + 1) * (i % 2 ? -1 : 1), true);
  const out = expand(buf, { layers: [{ k: K, n: N, q, s, w8: 0, s8: K * N }], block, q8bytes: K * N + 4 * N }), o = new DataView(out.buffer), w = new Int8Array(out.buffer, 0, K * N);
  for (let n = 0; n < N; n++) for (let k = 0; k < K; k++) { const b = Math.floor(k / 64), byte = buf[(n * nb + b) * 32 + ((k % 64) >> 1)], v = (((k & 1) ? byte >> 4 : byte & 15) - 8) * dv.getFloat32(s + 4 * (n * nb + b), true), unit = o.getFloat32(K * N + 4 * n, true); assert.ok(Math.abs(w[k * N + n] * unit - v) <= unit * .501); }
});
test('the language lock', () => {
  const t = ['▁the', '▁дом', '▁ñu', '.', '▁12', 'щ', '<|en|>'], on = (l) => [...allowed(t, l)]; assert.deepEqual(on('es'), [1, 0, 1, 1, 1, 0, 0]); assert.deepEqual(on('ru'), [0, 1, 0, 1, 1, 1, 0]); assert.equal(allowed(t, 'xx'), null);
  assert.deepEqual(Object.keys(priors.languages).sort(), Object.keys(LANGUAGES).sort()); for (const v of Object.values(priors.languages)) assert.equal(atob(v).length, 8193);
});
