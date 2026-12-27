// Voice to text: our own decoder around ONNX Runtime. No network calls: the caller hands over the model's bytes.
import { features, pieces } from './features.js';
import { allowed } from './languages.js';

const SUBSAMPLING = 0.08;                                            // seconds per encoder frame
const MAX_SYMBOLS = 10;
const DRIFT = 0.05;                                                 // `pull` stays under 0.02 when the language is right

export class Recognizer {
  /** @param ort ONNX Runtime Web. @param files { decoder, joiner: Uint8Array, tokens: string, parts: number,
   *  part: async (n) => ({ graph, weights }) }. The parts of the encoder are asked for one by one, and each is freed before the next.
   *  @param meta the model's manifest. */
  static async open(ort, files, meta, options = {}) {
    const o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', ...options };
    const r = new Recognizer();
    r.ort = ort; r.meta = meta;
    r.tokens = files.tokens.split('\n').filter(Boolean).map((l) => l.slice(0, l.lastIndexOf(' ')));
    r.blank = r.tokens.length - 1;
    r.encoder = [];
    for (let k = 0; k < files.parts; k++) { const { graph, weights } = await files.part(k); r.encoder.push(await ort.InferenceSession.create(graph, { ...o, externalData: [{ path: 'weights', data: weights }] })); }
    r.decoder = await ort.InferenceSession.create(files.decoder, o);
    r.joiner = await ort.InferenceSession.create(files.joiner, o);
    r.masks = new Map(); r.priors = files.priors ?? null; r.strength = 0.5;
    return r;
  }

  /** What to take off each token's score in this language: everything if it cannot be written in it, and up to `strength` x 10 if other languages use it far more. */
  bias(lang) {
    if (!lang) return null;
    if (!this.masks.has(lang)) {
      const ok = allowed(this.tokens, lang), p = this.priors?.languages[lang], use = p && Uint8Array.from(atob(p), (c) => c.charCodeAt(0)), b = new Float32Array(this.tokens.length);
      for (let i = 0; i < b.length; i++) b[i] = ok && !ok[i] ? 1e6 : use && /\p{L}/u.test(this.tokens[i]) ? use[i] * this.priors.unit * this.strength : 0; // never figures or marks
      this.masks.set(lang, b);
    }
    return this.masks.get(lang);
  }

  async #predict(token, h, c) {
    const { ort, decoder: d } = this, i = d.inputNames, o = d.outputNames;
    const r = await d.run({ [i[0]]: new ort.Tensor('int32', Int32Array.of(token), [1, 1]), [i[1]]: new ort.Tensor('int32', Int32Array.of(1), [1]), [i[2]]: h, [i[3]]: c });
    return { g: r[o[0]], h: r[o[2]], c: r[o[3]] };
  }

  /** One piece of audio (up to 80 s). Returns words with start, end and how sure the model is (0 to 1). `pull` is how
   *  strongly the model wanted to say something the chosen language does not say: near 0 when all is well. */
  async piece(pcm, lang = '') {
    const { ort, meta, blank } = this, f = features(pcm, meta.mels), bias = this.bias(lang);
    let pool = { audio_signal: new ort.Tensor('float32', f.data, [1, f.mels, f.frames]), length: new ort.Tensor('int64', BigInt64Array.of(BigInt(f.valid)), [1]) };
    for (const part of this.encoder) Object.assign(pool, await part.run(Object.fromEntries(part.inputNames.map((n) => [n, pool[n]]))));
    const out = pool.outputs, [, dim, T] = out.dims, x = out.data, frames = Math.min(T, Number(pool.encoded_lengths.data[0])); pool = null;
    const zero = () => new ort.Tensor('float32', new Float32Array(meta.predLayers * meta.predHidden), [meta.predLayers, 1, meta.predHidden]);
    let p = await this.#predict(blank, zero(), zero()), t = 0, here = 0, pull = 0, said = 0; const hyp = [], jn = this.joiner.inputNames, jo = this.joiner.outputNames[0];
    const frame = new Float32Array(dim);
    while (t < frames) {
      for (let k = 0; k < dim; k++) frame[k] = x[k * T + t];
      const l = (await this.joiner.run({ [jn[0]]: new ort.Tensor('float32', frame, [1, dim, 1]), [jn[1]]: p.g }))[jo].data;
      let best = blank, top = l[blank], raw = l[blank], rawBest = blank;
      for (let v = 0; v < blank; v++) { if (l[v] > raw) { raw = l[v]; rawBest = v; } const s = bias ? l[v] - bias[v] : l[v]; if (s > top) { top = s; best = v; } }
      if (rawBest !== blank) { said++; pull += Math.min(10, raw - l[best]); }
      let step = 0;
      if (meta.durations) { let m = -Infinity; for (let v = blank + 1; v < l.length; v++) if (l[v] > m) { m = l[v]; step = v - blank - 1; } }
      else step = best === blank ? 1 : 0;
      if (best !== blank) {
        let z = 0; for (let v = 0; v <= blank; v++) z += Math.exp(l[v] - (bias && v < blank ? bias[v] : 0) - top);
        hyp.push({ id: best, t, step, sure: 1 / z }); p = await this.#predict(best, p.h, p.c); here++;
        if (step === 0 && here >= MAX_SYMBOLS) step = 1;
      } else if (step === 0) step = 1;
      if (step) { t += step; here = 0; }
    }
    return Object.assign(this.#words(hyp), { pull: said ? pull / said : 0 });
  }

  #words(hyp) {
    const words = [];
    for (const { id, t, step, sure } of hyp) {
      const s = this.tokens[id], fresh = s.startsWith('▁'), text = s.replaceAll('▁', ' ').trim();
      const punct = text && !/[\p{L}\p{N}]/u.test(text);
      if (fresh && !(punct && !text.match(/[¿¡«„"(]/)) || !words.length) words.push({ text, start: t * SUBSAMPLING, end: (t + Math.max(1, step)) * SUBSAMPLING, sure: punct ? 1 : sure });
      else { const w = words.at(-1); w.text += text; w.end = (t + Math.max(1, step)) * SUBSAMPLING; if (!punct) w.sure = Math.min(w.sure, sure); }
    }
    return words.filter((w) => w.text);
  }

  /** Hears a piece and checks itself: when the model drifts into another language, it listens again with some silence in
   *  front, which is often enough to set it straight, and keeps the version that drifted least. */
  async #steady(pcm, lang) {
    let best = await this.piece(pcm, lang); this.again ??= 0;
    for (const pad of lang ? [16000, 8000] : []) {
      if (best.pull < DRIFT) break; this.again++;
      const x = new Float32Array(pad + pcm.length); x.set(pcm, pad); const o = await this.piece(x, lang), s = pad / 16000;
      if (o.length && (!best.length || o.pull < best.pull)) best = Object.assign(o.map((w) => ({ ...w, start: Math.max(0, w.start - s), end: Math.max(0, w.end - s) })), { pull: o.pull });
    }
    return best;
  }

  /** A whole recording at 16 kHz. Each piece is heard with up to `context` seconds around it, so the model keeps the thread
   *  (and the language); only the piece's own words are kept. `onWords` is called after each piece. */
  async listen(pcm, { lang = '', onWords, context = 20, max = 60 } = {}) {
    const all = [], R = 16000, room = (max + context) * R;
    for (const [a, b] of pieces(pcm, max)) {
      const spare = room - (b - a), from = Math.max(0, Math.min(a - Math.min(context * R, spare), pcm.length - room)), to = Math.min(pcm.length, from + room);
      const ws = (await this.#steady(pcm.subarray(from, to), lang)).map((w) => ({ ...w, start: w.start + from / R, end: w.end + from / R })).filter((w) => { const m = (w.start + w.end) / 2; return (m >= a / R || a === 0) && (m < b / R || b === pcm.length); });
      all.push(...ws); onWords?.(ws, b / pcm.length);
    }
    return { text: all.map((w) => w.text).join(' '), words: all };
  }
}
