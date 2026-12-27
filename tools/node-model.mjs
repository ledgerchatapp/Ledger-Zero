// Opens the voice model in Node, with the same code the app runs. For tests and measurements.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { gunzipSync } from 'node:zlib';
import * as ort from 'onnxruntime-web';
import { Recognizer } from '../listen/recognizer.js';
import priors from '../listen/priors.js';
import { expand } from '../listen/expand.js';

export async function openModel(dir, { fast = true, threads = 2 } = {}) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'))); ort.env.wasm.numThreads = threads; ort.env.logLevel = 'error';
  const read = (name) => { const f = meta.files.find((x) => x.name === name), out = new Uint8Array(f.bytes); let at = 0;
    for (const p of f.parts) { const b = gunzipSync(fs.readFileSync(path.join(dir, p.file))); if (createHash('sha256').update(b).digest('hex') !== p.sha256) throw Error('changed file: ' + p.file); out.set(b, at); at += b.length; }
    return out; };
  const q4 = read('weights.q4'), t = performance.now(), weights = fast ? expand(q4, meta) : q4, expandMs = Math.round(performance.now() - t);
  const g = fast ? 'graph8' : 'graph4', part = async (k) => ({ graph: read(`${g}.${k}.onnx`), weights: weights.subarray(...meta.parts[g][k]) });
  const r = await Recognizer.open(ort, { parts: meta.parts[g].length, part, decoder: read('decoder.onnx'), joiner: read('joiner.onnx'), tokens: new TextDecoder().decode(read('tokens.txt')), priors }, meta);
  r.expandMs = expandMs; return r;
}

export function readWav(file) {
  const b = fs.readFileSync(file); let i = 12; if (b.readUInt32LE(24) !== 16000 || b.readUInt16LE(22) !== 1 || b.readUInt16LE(34) !== 16) throw Error('needs 16 kHz mono 16-bit: ' + file);
  while (b.toString('latin1', i, i + 4) !== 'data') i += 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) & 1);
  const n = Math.min(b.readUInt32LE(i + 4), b.length - i - 8) >> 1, out = new Float32Array(n); for (let k = 0; k < n; k++) out[k] = b.readInt16LE(i + 8 + 2 * k) / 32768; return out;
}
