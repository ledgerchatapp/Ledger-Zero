import test from 'node:test'; import assert from 'node:assert/strict'; import { randomBytes } from 'node:crypto';
import { base45, Collector, frames, unbase45 } from '../hand/frames.js'; import init, { Answer, Pairing, Talk } from '../hand/web/zero_hand.js'; import wasm from '../hand/web/zero_hand_wasm.js';

test('RFC 9285 examples', () => { const e = (s) => base45(new TextEncoder().encode(s)); assert.equal(e('AB'), 'BB8'); assert.equal(e('Hello!!'), '%69 VD92EX0'); assert.equal(e('base-45'), 'UJCLQE7W581'); assert.equal(new TextDecoder().decode(unbase45('QED8WEX0')), 'ietf!'); assert.equal(unbase45('GGW:'), null); assert.equal(unbase45(':::'), null); });
test('any order, repeated, mixed with other codes', () => {
  for (const n of [1, 2, 362, 375, 376, 1154, 1250, 2896]) { const b = randomBytes(n), other = frames(randomBytes(900)), c = new Collector(), f = frames(b).sort(() => Math.random() - .5); let got = null;
    f.forEach((x, i) => { c.add('https://example.com'); c.add(other[i % other.length]); if (i) assert.equal(c.add(f[0]), null); got = c.add(x); }); assert.deepEqual(Buffer.from(got), b, String(n)); }
});
test('a wrong piece gives nothing', () => { const f = frames(randomBytes(1000)), c = new Collector(), b = unbase45(f[1]); b[50] ^= 1; assert.equal([f[0], base45(b), f[2]].map((x) => c.add(x)).at(-1), null); assert.equal(c.add('A'.repeat(5000)), null); });
test('the browser build pairs and passes notes', async () => {
  await init({ module_or_path: wasm }); const p = new Pairing(), a = new Answer(p.code()), bruno = a.talk(), ana = p.finish(a.code()); assert.equal(ana.number(), bruno.number()); assert.equal(p.code().length + a.code().length, 1154);
  const n = ana.seal('hola'); assert.equal(n.length, 362); assert.equal(Talk.load(bruno.save()).open(n), 'hola'); assert.equal(bruno.open(n), 'hola'); assert.throws(() => bruno.open(n), /not-for-us/); assert.throws(() => ana.seal(''), /length/);
});
