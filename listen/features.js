// 16 kHz mono audio -> normalised log-mel features, as NVIDIA NeMo computes them for Parakeet.
// Pure JavaScript, no dependencies: runs the same in a browser worker and in Node.

const RATE = 16000, WIN = 400, HOP = 160, FFT = 512, BINS = FFT / 2 + 1, PREEMPHASIS = 0.97, GUARD = 2 ** -24;

/** Slaney mel scale and area normalisation: librosa.filters.mel(sr=16000, n_fft=512, n_mels). */
function melFilters(mels) {
  const toMel = (f) => (f < 1000 ? f / (200 / 3) : 15 + Math.log(f / 1000) / (Math.log(6.4) / 27));
  const toHz = (m) => (m < 15 ? m * (200 / 3) : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27)));
  const top = toMel(RATE / 2), edge = Array.from({ length: mels + 2 }, (_, i) => toHz((top * i) / (mels + 1)));
  return Array.from({ length: mels }, (_, m) => {
    const [lo, mid, hi] = [edge[m], edge[m + 1], edge[m + 2]], area = 2 / (hi - lo), w = [];
    let first = -1;
    for (let b = 0; b < BINS; b++) {
      const f = (b * RATE) / FFT, v = Math.max(0, Math.min((f - lo) / (mid - lo), (hi - f) / (hi - mid))) * area;
      if (v > 0) { if (first < 0) first = b; w.push(v); }
    }
    return { first: Math.max(first, 0), w: Float64Array.from(w) };
  });
}

const HANN = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
const COS = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / FFT));
const SIN = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / FFT));
const REV = Uint16Array.from({ length: FFT }, (_, i) => { let r = 0; for (let b = 0; b < 9; b++) r |= ((i >> b) & 1) << (8 - b); return r; });

function fft(re, im) {
  for (let i = 0; i < FFT; i++) { const j = REV[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1, step = FFT / size;
    for (let i = 0; i < FFT; i += size) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = SIN[k * step], a = i + k, b = a + half;
      const x = re[b] * c + im[b] * s, y = im[b] * c - re[b] * s;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}

const cache = new Map();

/** @returns {{ data: Float32Array, mels: number, frames: number }} data is [mels][frames], each mel with mean 0 and deviation 1. */
export function features(pcm, mels = 128) {
  if (!cache.has(mels)) cache.set(mels, melFilters(mels));
  const filters = cache.get(mels), frames = Math.floor(pcm.length / HOP) + 1, valid = Math.max(1, Math.floor(pcm.length / HOP));
  const data = new Float32Array(mels * frames), re = new Float64Array(FFT), im = new Float64Array(FFT), pow = new Float64Array(BINS);
  const at = (i) => (i < 0 || i >= pcm.length ? 0 : i === 0 ? pcm[0] : pcm[i] - PREEMPHASIS * pcm[i - 1]);
  for (let t = 0; t < valid; t++) {
    re.fill(0); im.fill(0);
    const start = t * HOP - FFT / 2, pad = (FFT - WIN) / 2;
    for (let i = 0; i < WIN; i++) re[pad + i] = at(start + pad + i) * HANN[i];
    fft(re, im);
    for (let b = 0; b < BINS; b++) pow[b] = re[b] * re[b] + im[b] * im[b];
    for (let m = 0; m < mels; m++) {
      const { first, w } = filters[m]; let s = 0;
      for (let k = 0; k < w.length; k++) s += w[k] * pow[first + k];
      data[m * frames + t] = Math.log(s + GUARD);
    }
  }
  for (let m = 0; m < mels; m++) {
    let mean = 0, dev = 0; const o = m * frames;
    for (let t = 0; t < valid; t++) mean += data[o + t];
    mean /= valid;
    for (let t = 0; t < valid; t++) dev += (data[o + t] - mean) ** 2;
    dev = Math.sqrt(dev / Math.max(1, valid - 1)) + 1e-5;
    for (let t = 0; t < valid; t++) data[o + t] = (data[o + t] - mean) / dev;
  }
  return { data, mels, frames, valid };
}

/** Cuts long audio at its quietest moments, so no piece is longer than `max` seconds and no word is split. */
export function pieces(pcm, max = 60, min = 30) {
  const out = []; let from = 0;
  while (pcm.length - from > max * RATE) {
    let best = from + max * RATE, low = Infinity; const w = 4800, hop = 800;            // 0.3 s windows
    for (let i = from + min * RATE; i + w <= from + max * RATE; i += hop) {
      let e = 0; for (let k = i; k < i + w; k += 4) e += pcm[k] * pcm[k];
      if (e < low) { low = e; best = i + w / 2; }
    }
    out.push([from, best]); from = best;
  }
  if (pcm.length - from > RATE / 10) out.push([from, pcm.length]);
  return out;
}
