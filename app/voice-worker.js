// Runs the voice model. This file is served with its own "no network" policy: a worker does not inherit the page's.
import * as ort from './vendor/ort.wasm.min.mjs';
import { Recognizer } from './listen/recognizer.js';
import { read, slice } from './store.js';
import priors from './listen/priors.js';

let voice;
async function open() {
  const meta = JSON.parse(new TextDecoder().decode(await read('voice-manifest.json'))), fast = meta.mode !== 'light', f = (n) => read('voice-' + n).then((b) => new Uint8Array(b));
  ort.env.wasm.wasmBinary = await read('ort.wasm'); ort.env.wasm.wasmPaths = { mjs: new URL('./vendor/ort-wasm-simd-threaded.mjs', import.meta.url).href };
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - (navigator.hardwareConcurrency > 4 ? 2 : 0))) : 1; ort.env.logLevel = 'error';
  const g = fast ? 'graph8' : 'graph4', file = fast ? 'voice-weights.q8' : 'voice-weights.q4';
  const part = async (k) => ({ graph: await f(`${g}.${k}.onnx`), weights: new Uint8Array(await slice(file, ...meta.parts[g][k])) });
  return Recognizer.open(ort, { parts: meta.parts[g].length, part, decoder: await f('decoder.onnx'), joiner: await f('joiner.onnx'), tokens: new TextDecoder().decode(await read('voice-tokens.txt')), priors }, meta);
}
onmessage = async ({ data: { id, pcm, lang } }) => {
  try {
    const t = performance.now(); voice ??= await open(); const ready = performance.now();
    const r = pcm ? await voice.listen(pcm, { lang, onWords: (words, done) => postMessage({ id, words, done }) }) : { text: '', words: [] };
    postMessage({ id, result: r, loadMs: ready - t, ms: performance.now() - ready });
  } catch (e) { voice = undefined; postMessage({ id, error: String(e?.message ?? e) }); }
};
