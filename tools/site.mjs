// node tools/site.mjs VOICE_DIR OUT_DIR [ru-en en-es ...]   Puts together the whole site: static files, no build step on the server.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { execFileSync } from 'node:child_process'; import os from 'node:os';
const [voice, out, ...pairs] = process.argv.slice(2), root = path.join(import.meta.dirname, '..'), sha = (b) => createHash('sha256').update(b).digest('hex');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'vendor'), { recursive: true }); fs.mkdirSync(path.join(out, 'models'));
for (const d of ['app']) fs.cpSync(path.join(root, d), out, { recursive: true });
fs.mkdirSync(path.join(out, 'hand/web'), { recursive: true }); fs.copyFileSync(path.join(root, 'hand/frames.js'), path.join(out, 'hand/frames.js')); fs.cpSync(path.join(root, 'hand/web'), path.join(out, 'hand/web'), { recursive: true });
for (const d of ['listen', 'guard']) fs.cpSync(path.join(root, d), path.join(out, d), { recursive: true });
const nm = (p) => path.join(root, 'node_modules', p), ort = 'onnxruntime-web/dist/', bt = '@browsermt/bergamot-translator/worker/';
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs']) fs.copyFileSync(nm(ort + f), path.join(out, 'vendor', f));
for (const f of ['translator-worker.js', 'bergamot-translator-worker.js']) fs.copyFileSync(nm(bt + f), path.join(out, 'vendor', f));
fs.copyFileSync(nm('jsqr/dist/jsQR.js'), path.join(out, 'vendor/jsQR.js')); fs.copyFileSync(nm('qrcode-generator/dist/qrcode.mjs'), path.join(out, 'vendor/qrcode.mjs'));
const put = (rel, bytes) => { const f = path.join(out, 'models', rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, bytes); return './models/' + rel; };
const one = (store, rel, b) => ({ store, parts: [{ url: put(rel, b), bytes: b.length, sha256: sha(b) }] });
const packs = [], meta = JSON.parse(fs.readFileSync(path.join(voice, 'manifest.json')));
packs.push({ id: 'voice', files: [one('ort.wasm', 'ort.wasm', fs.readFileSync(nm(ort + 'ort-wasm-simd-threaded.wasm'))), one('voice-manifest.json', 'voice/manifest.json', fs.readFileSync(path.join(voice, 'manifest.json'))),
  ...meta.files.map((f) => ({ store: 'voice-' + f.name, parts: f.parts.map((p) => ({ url: put('voice/' + p.file, fs.readFileSync(path.join(voice, p.file))), bytes: p.bytes, sha256: p.sha256, gz: 1 })) }))] });
const engine = one('bergamot.wasm', 'bergamot.wasm', fs.readFileSync(nm(bt + 'bergamot-translator-worker.wasm')));
for (const pair of pairs) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-')); execFileSync('npm', ['pack', '--silent', '@langle/mt-' + pair], { cwd: tmp }); execFileSync('tar', ['xzf', fs.readdirSync(tmp).find((f) => f.endsWith('.tgz'))], { cwd: tmp });
  const p = path.join(tmp, 'package'), m = JSON.parse(fs.readFileSync(path.join(p, 'manifest.json'))), [from, to] = pair.split('-'); if (!m.files.vocab) throw Error(pair + ': separate vocabularies are not supported yet');
  packs.push({ id: 'mt-' + pair, from, to, files: [engine, ...['model', 'lex', 'vocab'].map((k) => ({ store: `mt-${pair}-${k}`, parts: m.files[k].parts.map((x) => { const b = fs.readFileSync(path.join(p, x.path)); if (sha(b) !== x.sha256) throw Error('changed file: ' + x.path); return { url: put(`mt/${pair}/${x.path}`, b), bytes: b.length, sha256: x.sha256 }; }) }))] });
  fs.rmSync(tmp, { recursive: true });
}
fs.writeFileSync(path.join(out, 'models/catalog.json'), JSON.stringify({ version: 1, packs }));
const shell = fs.readdirSync(out, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => fs.statSync(path.join(out, f)).isFile() && !f.startsWith('models/') && !['sw.js', '_headers'].includes(f)).sort();
const version = sha(shell.map((f) => sha(fs.readFileSync(path.join(out, f)))).join()).slice(0, 16), sw = path.join(out, 'sw.js');
fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/\/\*LIST\*\/.*?\/\*END\*\//, JSON.stringify(shell.map((f) => './' + f))).replace(/\/\*VERSION\*\/.*?\/\*END\*\//, `'${version}'`));
console.log(`${shell.length} files, version ${version}, packs: ${packs.map((p) => p.id).join(' ')}`);
