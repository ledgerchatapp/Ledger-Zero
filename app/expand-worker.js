// Makes the 8-bit copy, one layer at a time: a phone never holds the whole model in memory twice.
import { expandLayer, span } from './listen/expand.js';
onmessage = async ({ data: { layers, block, q8bytes } }) => {
  let h;
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-v1'), src = await (await dir.getFileHandle('voice-weights.q4')).getFile();
    h = await (await dir.getFileHandle('voice-weights.q8', { create: true })).createSyncAccessHandle(); h.truncate(q8bytes); let done = 0;
    for (const l of layers) { const { w, scales } = expandLayer(new Uint8Array(await src.slice(...span(l, block)).arrayBuffer()), l, block); if (h.write(w, { at: l.w8 }) !== w.length || h.write(scales, { at: l.s8 }) !== scales.length) throw Error('no space'); postMessage({ done: ++done / layers.length }); }
    h.flush(); h.close(); postMessage({ ok: true });
  } catch (e) { h?.close(); postMessage({ error: String(e?.message ?? e) }); }
};
