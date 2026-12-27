import { t, ui, why } from './strings.js';
import { installed, read } from './store.js';
import { LANGUAGES } from './listen/languages.js';
import { assess } from './guard/signals.js';
import { extract } from './guard/extract.js';
import { rest, route, translate } from './translate.js';
import { record, toPcm } from './audio.js';

const $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
document.documentElement.lang = ui; for (const e of document.querySelectorAll('[data-t]')) e.textContent = t(e.dataset.t); $('mic-label').textContent = t('hold');
const packs = await installed(), names = new Intl.DisplayNames([ui], { type: 'language' }), label = (c) => { const n = names.of(c) ?? c; return n[0].toUpperCase() + n.slice(1); };
const fill = (s, first, codes, pick) => { s.append(new Option(first, ''), ...codes.map((c) => new Option(label(c), c)).sort((a, b) => a.text.localeCompare(b.text))); if (codes.includes(pick)) s.value = pick; };
fill($('from'), t('auto'), Object.keys(LANGUAGES)); const targets = [...new Set(['en', ...packs.filter((p) => p.startsWith('mt-')).map((p) => p.split('-')[2])])]; fill($('to'), t('none'), targets, packs.some((p) => p.endsWith('-' + ui)) ? ui : '');
if (!packs.includes('voice')) $('status').textContent = t('novoice');

// Light mode keeps one engine in memory at a time: the ear closes before the translator opens, and the other way round.
const lean = packs.includes('voice') && JSON.parse(new TextDecoder().decode(await read('voice-manifest.json'))).mode === 'light';
let worker, job = 0, taping, last;
function hear(pcm, lang, onWords) {
  if (lean) rest();
  if (!worker) worker = new Worker('./voice-worker.js', { type: 'module' });
  return new Promise((ok, no) => { const id = ++job; worker.onerror = (e) => { worker.terminate(); worker = null; no(Error(e.message || 'worker')); };
    worker.onmessage = ({ data }) => { if (data.id !== id) return; if (data.error) no(Error(data.error)); else if (data.result) { if (lean) { worker.terminate(); worker = null; } ok(data); } else onWords?.(data.words, data.done); };
    worker.postMessage({ id, pcm, lang }, [pcm.buffer]); });
}

// The language of a text: by alphabet first, then by the small words that only one language uses this often.
const COMMON = { en: 'the and you to is of it that for have with this your are', es: 'que de la el en los por con una para no su las está me', fr: 'le la les des et est vous que pas pour dans une je sur', de: 'der die und das ist nicht sie ich ein mit zu auf es den', it: 'che di il la non per è un sono con della ho mi si', pt: 'que não de o uma para com você os em por mais do da', ro: 'și de la în nu să că pe este cu mai pentru ai din', nl: 'de het een en van ik je niet dat is op te voor zijn', pl: 'nie się na że do jest to w z jak co za proszę' };
export function guess(text) {
  const s = text.toLowerCase(); if (/[іїєґ]/.test(s)) return 'uk'; if (/[а-я]/.test(s)) return /[ъ]/.test(s) && !/[ыэ]/.test(s) ? 'bg' : 'ru'; if (/[α-ω]/.test(s)) return 'el';
  const w = s.split(/[^\p{L}]+/u); let best = 'en', top = 0; for (const [l, c] of Object.entries(COMMON)) { const set = new Set(c.split(' ')), n = w.filter((x) => set.has(x)).length; if (n > top) { top = n; best = l; } } return best;
}

const busy = (on, text = '') => { document.body.classList.toggle('busy', on); $('status').textContent = text; };
async function show(words, text, spoken, timing) {
  const from = spoken || guess(text), to = $('to').value; let versions = [], problem = '';
  $('heard').replaceChildren(...(words ? words.flatMap((w) => [el(w.sure < 0.5 ? 'mark' : 'span', w.text), ' ']) : [text])); $('unsure').hidden = !words?.some((w) => w.sure < 0.5);
  if (to && to !== from) { const steps = await route(from, to); if (steps?.length) versions = await translate(text, steps, lean); else problem = t('noroute'); }
  $('meaning-box').hidden = !versions.length; $('meaning').textContent = versions.at(-1) ?? '';
  const a = assess(text, ...versions); $('alarm').dataset.level = a.level; $('alarm-title').textContent = t(a.level + '_t'); $('alarm-why').replaceChildren(...a.signals.map((s) => el('li', why(s)))); $('alarm-advice').hidden = a.level === 'quiet';
  const x = extract(text), items = ['money', 'phones', 'links', 'emails', 'wallets', 'ibans'].flatMap((k) => x[k].map((v) => [t(k), v]));
  $('act').replaceChildren(...items.map(([k, v]) => { const li = el('li'), b = el('button', t('copy')); b.type = 'button'; b.hidden = a.level === 'stop'; b.onclick = async () => { await navigator.clipboard.writeText(v); b.textContent = t('copied'); }; li.append(el('span', k, 'k'), el('span', v, 'v'), b); return li; }));
  if (a.level !== 'stop' && (x.when?.hasDay || x.when?.hasTime)) { const li = el('li'), b = el('a', t('ics')), d = x.when.date, p = (n) => String(n).padStart(2, '0'), day = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`, at = x.when.hasTime ? `DTSTART:${day}T${p(d.getHours())}${p(d.getMinutes())}00` : `DTSTART;VALUE=DATE:${day}`;
    const sum = text.slice(0, 120).replace(/([\\;,])/g, '\\$1').replace(/\n/g, ' '); b.href = URL.createObjectURL(new Blob([`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Ledger Zero//EN\r\nBEGIN:VEVENT\r\nUID:${crypto.randomUUID()}\r\nDTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}\r\n${at}\r\nSUMMARY:${sum}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`], { type: 'text/calendar' })); b.download = 'ledger-zero.ics';
    li.append(el('span', t('when'), 'k'), el('span', d.toLocaleString(ui, x.when.hasTime ? { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' } : { weekday: 'long', day: 'numeric', month: 'long' }), 'v'), b); $('act').prepend(li); }
  $('act-box').hidden = !$('act').childElementCount; $('speed').textContent = timing ?? ''; $('out').hidden = false; busy(false, problem);
}
async function play(buffer) {
  $('out').hidden = true;
  try {
    busy(true, t(last ? 'thinking' : 'loading')); const pcm = await toPcm(buffer), secs = pcm.length / 16000, lang = $('from').value, live = [];
    const { result, ms } = await hear(pcm, lang, (w, done) => { live.push(...w); $('status').textContent = `${t('thinking')} ${Math.round(done * 100)} %`; }); last = !lean;
    if (!result.text) return busy(false, t('nospeech'));
    await show(result.words, result.text, lang, `${secs.toFixed(1)} ${t('secs')} ${(ms / 1000).toFixed(1)} ${t('s')}`);
  } catch (e) { console.error(e); busy(false, `${packs.includes('voice') ? t('bad') : t('novoice')} (${e.message})`); }
}
$('file').onchange = async (e) => { const f = e.target.files[0]; if (f) await play(await f.arrayBuffer()); e.target.value = ''; };
$('typed').onsubmit = (e) => { e.preventDefault(); const v = $('text').value.trim(); if (v) { busy(true, ''); show(null, v, $('from').value).catch((x) => busy(false, x.message)); } };
$('mic').onclick = async () => {
  if (taping) { const r = taping; taping = null; $('mic').setAttribute('aria-pressed', 'false'); $('mic-label').textContent = t('hold'); return play(await r.stop()); }
  try { taping = await record(); $('mic').setAttribute('aria-pressed', 'true'); $('mic-label').textContent = t('stop'); $('status').textContent = ''; } catch { $('status').textContent = t('nomic'); }
};
// The counter is a measurement, not a slogan: the room tries to get out and the browser has to stop it.
fetch('./probe').then(() => { $('count').textContent = '⚠ 1'; }, () => { $('count').textContent = '0'; });
globalThis.ledgerZero = { play, guess }; // for the tests in tests/room.py
