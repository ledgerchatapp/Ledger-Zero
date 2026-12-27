// Bytes to QR texts and back. A code holds up to 380 bytes, so it stays large enough for a phone camera. Longer things,
// such as the post-quantum keys of the pairing, take several codes that the screen shows in turn.
const A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:', ROOM = 380, MAGIC = 0x5a;
export function base45(b) { let s = ''; for (let i = 0; i < b.length; i += 2) if (i + 1 < b.length) { const n = b[i] * 256 + b[i + 1]; s += A[n % 45] + A[Math.floor(n / 45) % 45] + A[Math.floor(n / 2025)]; } else s += A[b[i] % 45] + A[Math.floor(b[i] / 45)]; return s; }
export function unbase45(s) {
  if (typeof s !== 'string' || s.length > 4300 || s.length % 3 === 1) return null; const out = [];
  for (let i = 0; i < s.length; i += 3) { const d = [...s.slice(i, i + 3)].map((c) => A.indexOf(c)); if (d.includes(-1)) return null; const n = d[0] + d[1] * 45 + (d[2] ?? 0) * 2025; if (d.length === 3) { if (n > 65535) return null; out.push(n >> 8, n & 255); } else { if (n > 255) return null; out.push(n); } }
  return Uint8Array.from(out);
}
/** One text per code. `set` ties the codes of one thing together. */
export function frames(bytes) {
  const size = ROOM - 5, n = Math.ceil(bytes.length / size); if (!n || n > 15) throw Error('length'); let h = 2166136261; for (const b of bytes) h = Math.imul(h ^ b, 16777619) >>> 0;
  return Array.from({ length: n }, (_, i) => base45(Uint8Array.from([MAGIC, h >> 8 & 255, h & 255, i, n, ...bytes.subarray(i * size, (i + 1) * size)])));
}
/** Collects codes in any order, repeated or mixed with codes that are not ours. Returns the bytes once all have been seen. */
export class Collector {
  #sets = new Map(); progress = [0, 0];
  add(text) {
    const b = unbase45(text); if (!b || b.length < 6 || b[0] !== MAGIC) return null; const [, x, y, i, n] = b, key = `${x}.${y}.${n}`; if (!n || n > 15 || i >= n) return null;
    if (!this.#sets.has(key)) { if (this.#sets.size === 8) this.#sets.delete(this.#sets.keys().next().value); this.#sets.set(key, new Map()); }
    const s = this.#sets.get(key); s.set(i, b.subarray(5)); this.progress = [s.size, n]; if (s.size < n) return null;
    this.#sets.delete(key); const out = new Uint8Array([...s.values()].reduce((a, p) => a + p.length, 0)); let at = 0; for (let k = 0; k < n; k++) { out.set(s.get(k), at); at += s.get(k).length; }
    let h = 2166136261; for (const c of out) h = Math.imul(h ^ c, 16777619) >>> 0; return (h >> 8 & 255) === x && (h & 255) === y ? out : null;
  }
}
