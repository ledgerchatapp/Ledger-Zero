import init, { Answer, Pairing, Talk } from './hand/web/zero_hand.js';
import wasm from './hand/web/zero_hand_wasm.js';
import qrcode from './vendor/qrcode.mjs';
import { Collector, frames } from './hand/frames.js';
import { read, remove, write, has } from './store.js';
import { assess } from './guard/signals.js';
import { h, t, ui, why } from './strings.js';

const $ = (id) => document.getElementById(id); document.documentElement.lang = ui; for (const e of document.querySelectorAll('[data-h]')) e.textContent = h(e.dataset.h);
await init({ module_or_path: wasm }); const FILE = 'talk', NOTE = 362;
let talk = (await has(FILE)) ? Talk.load(new Uint8Array(await read(FILE))) : null, pairing, timer, stream;
/** The new state is on disk before anything is shown: a key is never used by a phone that could forget it was used. */
const keep = async () => write(FILE, talk.save());
const say = (s) => { $('status').textContent = s; };
function view() { $('pair').hidden = !!talk; $('talk').hidden = !talk; if (talk) $('number').textContent = talk.number().replace(/(...)/, '$1 '); }

function draw(text) {
  const q = qrcode(0, 'L'); q.addData(text, 'Alphanumeric'); q.make(); const n = q.getModuleCount(), c = $('qr'), px = Math.floor(c.width / (n + 8)), off = Math.floor((c.width - n * px) / 2), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect(off + x * px, off + y * px, px, px);
}
function show(list, caption, next) {
  stop(); $('got').hidden = true; const codes = list.flatMap((b) => frames(b)); let i = 0; const tick = () => { draw(codes[i]); globalThis.ledgerHand.now = i; $('caption').textContent = codes.length > 1 ? `${caption} (${i + 1}/${codes.length})` : caption; i = (i + 1) % codes.length; };
  tick(); if (codes.length > 1) timer = setInterval(tick, 450); globalThis.ledgerHand.codes = codes; $('code').hidden = false; $('next').hidden = !next; if (next) { $('next').textContent = next[0]; $('next').onclick = next[1]; } $('code').scrollIntoView({ block: 'center' });
}
function stop() { clearInterval(timer); $('code').hidden = true; $('camera').hidden = true; stream?.getTracks().forEach((x) => x.stop()); stream = null; $('video').srcObject = null; }

let onBytes; const collector = { c: new Collector() };
/** Everything the camera sees ends here. */
async function feed(text) { const b = collector.c.add(text), [a, n] = collector.c.progress; if (n > 1) $('seen').textContent = `${a}/${n}`; if (b && onBytes) await onBytes(b); return !!b; }
async function scan(handler) {
  stop(); say(''); $('got').hidden = true; collector.c = new Collector(); let done = false; onBytes = async (b) => { if (done) return; try { done = true; await handler(b); } catch (e) { done = false; say(h(e.message) || h('malformed')); } };
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } }); } catch { return say(h('nocamera')); }
  const v = $('video'), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), mine = stream; v.srcObject = stream; await v.play(); $('camera').hidden = false; $('seen').textContent = h('aim');
  let last = ''; while (stream === mine) { if (v.videoWidth) { const s = Math.min(v.videoWidth, v.videoHeight), out = Math.min(s, 960); c.width = c.height = out; g.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, out, out); const r = globalThis.jsQR(g.getImageData(0, 0, out, out).data, out, out, { inversionAttempts: 'dontInvert' }); if (r?.data && r.data !== last) { last = r.data; await feed(last); } } await new Promise((r) => setTimeout(r, 60)); }
}
const started = async (x) => { talk = x; await keep(); view(); };
$('show').onclick = () => { pairing = new Pairing(); show([pairing.code()], h('c1'), [h('n1'), () => scan(async (b) => { const x = pairing.finish(b); pairing = null; stop(); await started(x); say(h('paired')); })]); };
$('scan').onclick = () => scan(async (b) => { const a = new Answer(b), x = a.talk(); await started(x); show([a.code()], h('c2'), [h('n2'), () => { stop(); say(h('paired')); }]); });
$('write').onsubmit = async (e) => { e.preventDefault(); const text = $('note').value.trim(); if (!text) return; try { const all = talk.seal(text); await keep(); $('note').value = ''; const notes = []; for (let i = 0; i < all.length; i += NOTE) notes.push(all.slice(i, i + NOTE)); show(notes, h('c3'), [h('n3'), stop]); } catch (x) { say(h(x.message)); } };
$('read').onclick = () => { $('got').hidden = true; $('text').textContent = $('warn').textContent = ''; scan(async (b) => { const text = talk.open(b); await keep(); if (text === undefined || text === null) { say(h('more')); throw Error('more'); } stop(); say(''); $('text').textContent = text; const a = assess(text); $('warn').textContent = a.level === 'quiet' ? '' : `${t(a.level + '_t')} ${a.signals.map(why).join(' ')}`; $('got').hidden = false; }); };
$('close').onclick = stop; $('forget').onclick = async () => { if (!confirm(h('sure'))) return; await remove(FILE); talk = null; stop(); view(); };
globalThis.ledgerHand = { feed, now: 0 }; view(); document.body.dataset.ready = '1';
