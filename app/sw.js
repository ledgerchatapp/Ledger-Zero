// Opens the app with no internet, and guards the room: it answers only the files in the list. A page that tried to smuggle
// something out inside an address, such as ./x.js?what-you-said, gets a refusal here and nothing leaves the phone.
const LIST = /*LIST*/[]/*END*/, VERSION = /*VERSION*/'dev'/*END*/, HERE = new URL('./', location).pathname;
oninstall = (e) => e.waitUntil((async () => { const c = await caches.open(VERSION); await c.addAll(LIST.map((f) => new Request(f, { cache: 'reload' }))); await skipWaiting(); })());
onactivate = (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k); await clients.claim(); })());
onfetch = (e) => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return e.respondWith(Response.error());
  e.respondWith((async () => {
    let p = u.pathname.slice(HERE.length); if (p === '') p = 'index.html';
    const hit = !u.search && await (await caches.open(VERSION)).match(new URL('./' + p, location).href); if (hit) return hit;
    const from = e.clientId && await clients.get(e.clientId);              // only the setup page may reach the server, and only for models
    if (from && new URL(from.url).pathname === HERE + 'setup.html' && !u.search && p.startsWith('models/')) return fetch(e.request);
    return new Response('closed', { status: 403 });
  })());
};
