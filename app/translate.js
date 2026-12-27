import { installed, read } from './store.js';

let worker, next = 0, ready; const waiting = new Map(), loaded = new Set();
const call = (name, ...args) => new Promise((ok, no) => { const id = ++next; waiting.set(id, [ok, no]); worker.postMessage({ id, name, args }); });
function start() {
  worker = new Worker('./translate-worker.js');
  worker.onmessage = ({ data: { id, result, error } }) => { const [ok, no] = waiting.get(id) ?? []; waiting.delete(id); if (error) no?.(Error(error.message)); else ok?.(result); };
  worker.onerror = (e) => { for (const [, no] of waiting.values()) no(Error(e.message || 'translator stopped')); waiting.clear(); };
  return call('initialize', { cacheSize: 0 });
}

/** The steps from one language to another with what is installed: directly, or through English. Null when there is no way. */
export async function route(from, to) {
  if (!from || from === to) return [];
  const have = new Set((await installed()).filter((n) => n.startsWith('mt-')).map((n) => n.slice(3)));
  if (have.has(`${from}-${to}`)) return [{ from, to }];
  return have.has(`${from}-en`) && have.has(`en-${to}`) ? [{ from, to: 'en' }, { from: 'en', to }] : null;
}

/** Returns every version along the way, the last one being the wanted language. The scam check reads them all.
 *  With `lean`, one language pair is in memory at a time. */
export async function translate(text, steps, lean = false) {
  const out = []; let now = text;
  for (const { from, to } of steps) {
    if (lean) { rest(); await new Promise((r) => setTimeout(r, 300)); }                                  // the browser needs a moment to take the memory back
    await (ready ??= start());
    const key = `${from}-${to}`;
    if (!loaded.has(key)) { const [model, shortlist, vocab] = await Promise.all(['model', 'lex', 'vocab'].map((k) => read(`mt-${key}-${k}`))); await call('loadTranslationModel', { from, to }, { model, shortlist, vocabs: [vocab] }); loaded.add(key); }
    now = (await call('translate', { models: [{ from, to }], texts: [{ text: now, html: false }] }))[0].target.text; out.push(now);
  }
  return out;
}

/** Gives the translator's memory back. The next translation starts it again. */
export function rest() { worker?.terminate(); worker = ready = undefined; loaded.clear(); waiting.clear(); }
