// The download carries 4-bit weights. Browsers multiply 8-bit integers about twice as fast as 4-bit blocks, so the phone
// writes its own 8-bit copy once, when it installs the model. One scale per column; no second download.

/** One layer. `bytes` starts at the layer's 4-bit codes and holds its scales right behind them. */
export function expandLayer(bytes, { k: K, n: N, q, s }, block) {
  const nb = Math.ceil(K / block), half = block / 2, f = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), row = new Float32Array(nb * block), w = new Int8Array(K * N), scales = new Uint8Array(4 * N), o = new DataView(scales.buffer);
  for (let n = 0; n < N; n++) {
    let top = 0;
    for (let b = 0; b < nb; b++) {
      const scale = f.getFloat32(s - q + 4 * (n * nb + b), true), at = (n * nb + b) * half, end = b * block;
      for (let j = 0; j < half; j++) {
        const v = bytes[at + j], x = ((v & 15) - 8) * scale, y = ((v >> 4) - 8) * scale;
        row[end + 2 * j] = x; row[end + 2 * j + 1] = y;
        const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y; if (ax > top) top = ax; if (ay > top) top = ay;
      }
    }
    const unit = top / 127 || 1, inv = 1 / unit;
    for (let k = 0, p = n; k < K; k++, p += N) w[p] = Math.round(row[k] * inv);
    o.setFloat32(4 * n, unit, true);
  }
  return { w, scales };
}
export const span = ({ k, n, q, s }, block) => [q, s + 4 * n * Math.ceil(k / block)];

/** All the layers at once, in memory: for Node. The app goes layer by layer, from file to file. */
export function expand(q4, { layers, block, q8bytes }) {
  const out = new Uint8Array(q8bytes);
  for (const l of layers) { const { w, scales } = expandLayer(q4.subarray(...span(l, block)), l, block); out.set(new Uint8Array(w.buffer), l.w8); out.set(scales, l.s8); }
  return out;
}
