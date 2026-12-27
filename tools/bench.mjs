// node tools/bench.mjs MODEL_DIR LIST.tsv OUT.tsv [--lang es] [--light] [--threads 2] [--strength 0.5] [--context 20] [--max 60]    LIST: id <tab> wav per line
import fs from 'node:fs'; import { openModel, readWav } from './node-model.mjs';
const [dir, list, out] = process.argv.slice(2), opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
const r = await openModel(dir, { fast: !process.argv.includes('--light'), threads: +opt('threads', 2) }), lang = opt('lang', '');
if (opt('strength')) r.strength = +opt('strength');
const f = fs.createWriteStream(out), context = +opt('context', 20), max = +opt('max', 60);
for (const line of fs.readFileSync(list, 'utf8').trim().split('\n')) {
  const [id, wav] = line.split('\t'), x = readWav(wav), t = performance.now(), { text } = await r.listen(x, { lang, context, max });
  f.write([id, (x.length / 16000).toFixed(3), ((performance.now() - t) / 1000).toFixed(3), text].join('\t') + '\n');
}
f.end(() => { console.log(`${out}: expand ${r.expandMs} ms, memory ${Math.round(process.memoryUsage().rss / 1e6)} MB, listened again ${r.again ?? 0} times`); process.exit(0); });
