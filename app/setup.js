// The only page that may use the network, and only to its own site. It never sees a voice note or a message.
import { installed, read, remove, write, writer } from './store.js';
import { ui } from './strings.js';

const T = ui === 'es' ? { back: 'Volver a la sala', lead: 'Descarga una vez. Después, sin internet para siempre.', get: 'Instalar', del: 'Quitar', ok: 'Instalado', voice: 'Voz a texto, 25 idiomas', light: 'Voz a texto, 25 idiomas · modo ligero, menos memoria', to: 'Traducir', check: 'Comprobando…', expand: 'Preparando el modelo para este móvil…', fail: 'No se ha podido instalar. No se ha guardado nada a medias.', free: 'Espacio libre', room: 'Hace falta más espacio libre. Prueba el modo ligero, o libera' }
  : { back: 'Back to the room', lead: 'Download once. Then no internet, ever.', get: 'Install', del: 'Remove', ok: 'Installed', voice: 'Voice to text, 25 languages', light: 'Voice to text, 25 languages · light mode, less memory', to: 'Translate', check: 'Checking…', expand: 'Getting the model ready for this phone…', fail: 'It could not be installed. Nothing was left half done.', free: 'Free space', room: 'Not enough free space. Try light mode, or free up' };
const $ = (id) => document.getElementById(id), names = new Intl.DisplayNames([ui], { type: 'language' }), mb = (n) => `${Math.round(n / 1e6)} MB`;
$('back').textContent = T.back; $('lead').textContent = T.lead; document.documentElement.lang = ui;
navigator.serviceWorker?.register('./sw.js').catch(() => {}); navigator.storage.persist?.();

const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
/** Fetches one part, unpacks it and refuses it unless its fingerprint is the one in the catalogue. */
async function part(p) {
  const r = await fetch(p.url); if (!r.ok) throw Error(`${p.url}: ${r.status}`);
  const b = await new Response(p.gz ? r.body.pipeThrough(new DecompressionStream('gzip')) : r.body).arrayBuffer();
  if (hex(await crypto.subtle.digest('SHA-256', b)) !== p.sha256) throw Error('changed file: ' + p.url);
  return b;
}
async function install(pack, bar) {
  if (navigator.storage.estimate && pack.id === 'voice') { const { quota, usage } = await navigator.storage.estimate(), need = pack.mode === 'fast' ? 1.05e9 : 4e8; if (quota - usage < need) throw Error(`${T.room} ${mb(need)}`); }
  const total = pack.files.reduce((n, f) => n + f.parts.reduce((m, p) => m + p.bytes, 0), 0); let got = 0;
  for (const f of pack.files) { const w = await writer(f.store); for (const p of f.parts) { await w.write(await part(p)); got += p.bytes; bar.value = got / total; } await w.close(); }
  if (pack.id === 'voice') {
    const meta = JSON.parse(new TextDecoder().decode(await read('voice-manifest.json'))); meta.mode = pack.mode;
    if (pack.mode === 'fast') { $('status').textContent = T.expand; bar.value = 0;
      await new Promise((ok, no) => { const w = new Worker('./expand-worker.js', { type: 'module' }); w.onmessage = ({ data }) => { if (data.done) { bar.value = data.done; return; } w.terminate(); data.ok ? ok() : no(Error(data.error)); }; w.onerror = (e) => no(Error(e.message)); w.postMessage(meta); });
      await remove('voice-weights.q4'); }
    await write('voice-manifest.json', JSON.stringify(meta));
  }
  await write(pack.id + '.ok', '1');
}
async function drop(pack) { await remove(pack.id + '.ok'); for (const f of pack.files) await remove(f.store); if (pack.id === 'voice') await remove('voice-weights.q8'); }

const catalog = await (await fetch('./models/catalog.json')).json();
async function draw() {
  const have = new Set(await installed()), est = await navigator.storage.estimate(); $('space').textContent = `${T.free}: ${mb(est.quota - est.usage)}`;
  const packs = catalog.packs.flatMap((p) => p.id === 'voice' ? [{ ...p, mode: 'fast', files: p.files.filter((f) => !f.store.startsWith('voice-graph4')) }, { ...p, mode: 'light', files: p.files.filter((f) => !f.store.startsWith('voice-graph8')) }] : [p]);
  const mode = have.has('voice') ? JSON.parse(new TextDecoder().decode(await read('voice-manifest.json'))).mode : '';
  $('packs').replaceChildren(...packs.map((p) => {
    const li = document.createElement('li'), name = document.createElement('span'), size = document.createElement('span'), b = document.createElement('button'), on = have.has(p.id) && (!p.mode || p.mode === mode);
    name.textContent = p.id === 'voice' ? T[p.mode === 'fast' ? 'voice' : 'light'] : `${T.to}: ${names.of(p.from)} → ${names.of(p.to)}`; size.textContent = on ? T.ok : mb(p.files.reduce((n, f) => n + f.parts.reduce((m, q) => m + q.bytes, 0), 0)); size.className = 'quiet';
    b.type = 'button'; b.textContent = on ? T.del : T.get; b.dataset.pack = p.id + (p.mode ? ':' + p.mode : '');
    b.onclick = async () => {
      for (const x of document.querySelectorAll('.packs button')) x.disabled = true;
      if (on) await drop(p); else { const bar = document.createElement('progress'); bar.value = 0; li.append(bar);
        try { await drop(p); await install(p, bar); $('status').textContent = T.ok; } catch (e) { console.error(e); await drop(p); $('status').textContent = `${T.fail} (${e.message})`; } }
      await draw();
    };
    li.append(name, size, b); return li;
  }));
}
await draw(); document.body.dataset.ready = '1';
