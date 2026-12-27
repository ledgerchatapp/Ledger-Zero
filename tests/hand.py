#!/usr/bin/env python3
"""Two phones with no network pair and pass notes. Each one reads the pixels that the other one draws.
python3 tests/hand.py SITE_DIR"""
import asyncio, os, subprocess, sys, time
from playwright.async_api import async_playwright
SITE = sys.argv[1]; PORT = '8124'; URL = f'http://localhost:{PORT}'; HERE = os.path.dirname(os.path.abspath(__file__)); SHOTS = os.environ.get('SHOTS'); fails = []
def check(n, ok, extra=''): print(('ok   ' if ok else 'FAIL ') + n, extra); ok or fails.append(n)
FAKE = "navigator.mediaDevices.getUserMedia=async()=>{const c=document.createElement('canvas');c.width=c.height=64;c.getContext('2d').fillRect(0,0,64,64);return c.captureStream(5)}"
PIXELS = "()=>{const c=document.getElementById('qr'),o=document.createElement('canvas');o.width=o.height=640;const g=o.getContext('2d');g.filter='blur(0.8px)';g.drawImage(c,0,0,640,640);return o.toDataURL('image/png')}"
LOOK = """async(u)=>{const i=new Image;const b=Uint8Array.from(atob(u.split(',')[1]),c=>c.charCodeAt(0));const m=await createImageBitmap(new Blob([b]));const c=document.createElement('canvas');c.width=m.width;c.height=m.height;const g=c.getContext('2d');g.drawImage(m,0,0);
  const r=jsQR(g.getImageData(0,0,c.width,c.height).data,c.width,c.height);if(!r?.data)return 'unread';await ledgerHand.feed(r.data);return 'read'}"""
async def main():
    srv = subprocess.Popen(['node', os.path.join(HERE, '../tools/serve.mjs'), SITE, PORT], stdout=subprocess.DEVNULL); time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(); phones = []
            for name in ('ana', 'bruno', 'eva'):
                c = await b.new_context(locale='es-ES', viewport={'width': 390, 'height': 844}); g = await c.new_page(); g.on('pageerror', lambda e, n=name: print('   page error', n, str(e)[:300])); await g.add_init_script(FAKE)
                await g.goto(URL + '/setup.html'); await g.evaluate('navigator.serviceWorker.ready'); await g.wait_for_function('navigator.serviceWorker.controller'); await g.goto(URL + '/hand.html'); await g.wait_for_selector('body[data-ready]'); phones.append((c, g))
            srv.terminate(); srv.wait(); [await c.set_offline(True) for c, _ in phones]; (_, ana), (_, bruno), (_, eva) = phones
            for g in (ana, bruno, eva): await g.reload(); await g.wait_for_selector('body[data-ready]')
            async def pass_codes(src, *dst):                    # wait for each picture in turn, as a camera would
                n, seen, bad, reads = await src.evaluate('ledgerHand.codes.length'), set(), 0, []
                for _ in range(60):
                    i = await src.evaluate('ledgerHand.now')
                    if i not in seen:
                        px = await src.evaluate(PIXELS)
                        if await src.evaluate('ledgerHand.now') != i: continue
                        rs = [await d.evaluate(LOOK, px) for d in dst]; bad += 'unread' in rs; 'unread' in rs or seen.add(i)
                    if len(seen) == n: break
                    await asyncio.sleep(.08)
                return n, len(seen), bad
            await bruno.click('#scan'); await ana.click('#show'); r = await pass_codes(ana, bruno); check('Bruno reads the post-quantum key', r[0] == r[1], f'{r[0]} codes, {r[2]} misreads')
            if SHOTS: await ana.screenshot(path=SHOTS + '/hand-pair.png')
            await bruno.wait_for_selector('#code:not([hidden])'); await ana.click('#next'); await asyncio.sleep(.3); r = await pass_codes(bruno, ana); check('Ana reads the answer', r[0] == r[1], f'{r[0]} codes, {r[2]} misreads')
            await ana.wait_for_selector('#talk:not([hidden])'); na, nb = await ana.inner_text('#number'), await bruno.inner_text('#number'); check('both show the same number', na == nb and len(na) == 7, na)
            await bruno.click('#next')
            async def note(a, z, text, *others):
                await z.click('#read'); [await o.click('#read') for o in others if await o.is_visible('#read')]; await asyncio.sleep(.2); await a.fill('#note', text); await a.evaluate('()=>{window.before=ledgerHand.codes}'); await a.click('#write button'); await a.wait_for_function('()=>ledgerHand.codes!==window.before'); r = await pass_codes(a, z, *others)
                try: await z.wait_for_selector('#got:not([hidden])', timeout=5000)
                except Exception: pass
                got = await z.inner_text('#text') if await z.is_visible('#got') else await z.inner_text('#status'); return got, r
            got, r = await note(ana, bruno, 'Nos vemos en la salida norte a las 18:30. Trae el cargador. 🔋'); check('a note, in one code', got.startswith('Nos vemos en la salida norte') and '🔋' in got and r[0] == 1, got)
            if SHOTS: await ana.screenshot(path=SHOTS + '/hand-note.png'); await bruno.screenshot(path=SHOTS + '/hand-read.png')
            long = 'Esto es más largo. ' * 60; got, r = await note(bruno, ana, long); check('a long note, in several codes', got.strip() == long.strip(), f'{r[0]} codes')
            px = await bruno.evaluate(PIXELS); await ana.click('#read'); await asyncio.sleep(.2); await ana.evaluate(LOOK, px); await asyncio.sleep(.2); check('the same code read again is refused', 'ya se leyó' in await ana.inner_text('#status'))
            await eva.click('#scan'); await ana.fill('#note', 'secreto'); await ana.evaluate('()=>{window.before=ledgerHand.codes}'); await ana.click('#write button'); await ana.wait_for_function('()=>ledgerHand.codes!==window.before'); await pass_codes(ana, eva); await asyncio.sleep(.2); check('a stranger who films it gets nothing', not await eva.is_visible('#got') and not await eva.is_visible('#talk'))
            await bruno.reload(); await bruno.wait_for_selector('body[data-ready]'); await bruno.click('#read'); await asyncio.sleep(.2); await pass_codes(ana, bruno); await bruno.wait_for_selector('#got:not([hidden])', timeout=5000); check('it still opens after closing and opening the app', await bruno.inner_text('#text') == 'secreto')
            await bruno.click('#read'); await asyncio.sleep(.2); await bruno.evaluate(LOOK, await ana.evaluate(PIXELS)); await asyncio.sleep(.2); old = 'ya se leyó' in await bruno.inner_text('#status')   # the camera sees the old note first...
            await ana.fill('#note', 'nueva'); await ana.evaluate('()=>{window.before=ledgerHand.codes}'); await ana.click('#write button'); await ana.wait_for_function('()=>ledgerHand.codes!==window.before'); await pass_codes(ana, bruno); await asyncio.sleep(.2)
            check('an old code in front of the camera does not block the new one', old and await bruno.inner_text('#text') == 'nueva')
            got, _ = await note(ana, bruno, 'Hola mamá, tengo un número nuevo. Envíame el código que te ha llegado, es urgente'); check('a note that smells like a scam warns', 'estafa' in await bruno.inner_text('#warn'), await bruno.inner_text('#warn')); await b.close()
    finally: srv.poll() is None and srv.terminate()
    print('\n%s' % ('ALL PASSED' if not fails else f'{len(fails)} FAILED: {fails}')); sys.exit(bool(fails))
asyncio.run(main())
