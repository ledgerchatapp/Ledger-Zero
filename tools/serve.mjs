// node tools/serve.mjs SITE_DIR [PORT]   A static server that honours the _headers file, as Cloudflare Pages and Netlify do.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const [dir, port = '8080'] = process.argv.slice(2), root = path.resolve(dir), rules = []; let r;
for (const l of fs.readFileSync(path.join(root, '_headers'), 'utf8').split('\n')) { if (/^\S/.test(l)) rules.push(r = { p: l.trim(), h: [] }); else if (l.trim()) { const i = l.indexOf(':'); r.h.push([l.slice(0, i).trim(), l.slice(i + 1).trim()]); } }
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', wasm: 'application/wasm' };
http.createServer((q, s) => {
  const url = new URL(q.url, 'http://x'), p = decodeURIComponent(url.pathname), f = path.join(root, p === '/' ? 'index.html' : p); if (process.env.LOG) console.log(q.url);
  if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { s.writeHead(404).end(); return; }
  for (const { p: at, h } of rules) if (at === '/*' || at === p) for (const [k, v] of h) s.setHeader(k, v);
  s.setHeader('Content-Type', TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream'); fs.createReadStream(f).pipe(s);
}).listen(+port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
