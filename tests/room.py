#!/usr/bin/env python3
"""End to end in a real browser: install, cut the network, read real voice notes, and try to get data out of the room.
python3 tests/room.py SITE_DIR RUSSIAN.wav ENGLISH.wav     (needs: pip install playwright)"""
import asyncio, base64, os, shutil, subprocess, sys, tempfile, threading, time
from playwright.async_api import async_playwright
SITE, RU, EN = sys.argv[1:4]; PORT = '8123'; URL = f'http://localhost:{PORT}'; HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.environ.get('SHOTS')
fails = []; peak = 0
def watch():                                                   # the most memory any single page process used
    global peak
    while True:
        for d in os.listdir('/proc') if os.path.isdir('/proc') else []:
            try:
                if d.isdigit() and '--type=renderer' in open(f'/proc/{d}/cmdline').read(): peak = max(peak, int(open(f'/proc/{d}/statm').read().split()[1]) * 4096)
            except OSError: pass
        time.sleep(.1)
def check(name, ok, extra=''):
    print(('ok   ' if ok else 'FAIL ') + name, extra); ok or fails.append(name)
async def main():
    env = {**os.environ, 'LOG': '1'}; log = open('/tmp/zero-requests.log', 'w+'); srv = subprocess.Popen(['node', os.path.join(HERE, '../tools/serve.mjs'), SITE, PORT], stdout=log, env=env); time.sleep(1)
    try:
        async with async_playwright() as p:
            home = tempfile.mkdtemp(); b = c = await p.chromium.launch_persistent_context(home, locale='es-ES', viewport={'width': 1200, 'height': 900}); g = await c.new_page()  # a real profile: private windows have little room
            g.on('console', lambda m: m.type == 'error' and 'Content Security Policy' not in m.text and 'closed' not in m.text and print('   console:', m.text[:220])); g.on('pageerror', lambda e: print('   page error:', str(e)[:300]))
            await g.goto(URL + '/setup.html'); await g.wait_for_selector('body[data-ready]')
            await g.evaluate('navigator.serviceWorker.ready'); mode = os.environ.get('MODE', 'fast')
            for pack in ('voice:' + mode, 'mt-ru-en', 'mt-en-es'):
                t = time.time(); await g.click(f'button[data-pack="{pack}"]'); await g.wait_for_function("(p)=>{const b=document.querySelector(`button[data-pack=\"${p}\"]`);return b&&!b.disabled}", arg=pack, timeout=300000)
                check('install ' + pack, 'Instalado' in await g.inner_text('#status'), f'{time.time()-t:.1f} s')
            if SHOTS: await g.screenshot(path=SHOTS + '/setup.png', full_page=True)
            await g.goto(URL + '/'); await g.wait_for_function("()=>document.getElementById('count').textContent!=='…'")
            check('the room cannot connect', await g.inner_text('#count') == '0'); check('threads available', await g.evaluate('crossOriginIsolated'))
            srv.terminate(); srv.wait(); await c.set_offline(True)                                    # no server, no network
            await g.reload(); await g.wait_for_function("()=>document.getElementById('count').textContent!=='…'"); check('opens with no internet', 'Ledger Zero' in await g.inner_text('header'))
            threading.Thread(target=watch, daemon=True).start(); b64 = lambda f: base64.b64encode(open(f, 'rb').read()).decode()
            async def play(f, lang, to):
                await g.select_option('#from', lang); await g.select_option('#to', to)
                await g.evaluate("async(s)=>{await ledgerZero.play(Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer)}", b64(f))
                return [await g.inner_text(x) for x in ('#heard', '#meaning', '#speed', '#status')] if await g.is_visible('#out') else ['', '', '', await g.inner_text('#status')]
            for i in (1, 2):
                t = time.time(); h, m, s, st = await play(RU, 'ru', 'es'); check(f'Russian voice, read in Spanish ({i})', len(h) > 40 and len(m) > 40, f'\n     {h}\n     {m}\n     {s} {st}\n     from file to translation: {time.time() - t:.1f} s')
            if SHOTS: await g.screenshot(path=SHOTS + '/room.png', full_page=True)
            h, m, s, st = await play(EN, 'en', 'es'); check('English voice, read in Spanish', len(h) > 40 and len(m) > 40, f'\n     {h}\n     {m}\n     {s} {st}')
            print(f'     most memory used by the page, {mode} mode: {peak/1e6:.0f} MB')
            await g.select_option('#from', 'ru'); await g.fill('#text', 'Переведи 500 € на безопасный счёт сегодня, иначе твой аккаунт заблокирован. Пришли мне код из смс. Позвони +7 916 123-45-67'); await g.click('#typed button'); await asyncio.sleep(4); print('   ', await g.inner_text('#status'))
            await g.wait_for_function("()=>document.getElementById('alarm').dataset.level==='stop'"); check('a scam in Russian warns in Spanish', True, '| ' + ' | '.join((await g.inner_text('#alarm')).split('\n'))[:400]); check('finds the money and the phone, with nothing to press', '500' in await g.inner_text('#act') and '916' in await g.inner_text('#act') and 'Copiar' not in await g.inner_text('#act'))
            if SHOTS:
                await g.screenshot(path=SHOTS + '/alarm.png', full_page=True); await g.set_viewport_size({'width': 390, 'height': 844}); await g.screenshot(path=SHOTS + '/phone.png', full_page=True)
                check('no sideways scroll on a phone', await g.evaluate('document.documentElement.scrollWidth<=innerWidth'))
            # back online, with the server up: now try to escape
            log.seek(0, 2); srv2 = subprocess.Popen(['node', os.path.join(HERE, '../tools/serve.mjs'), SITE, PORT], stdout=log, env=env); time.sleep(1); await c.set_offline(False); at = log.tell()
            esc = await g.evaluate("""async()=>{const r={},T=(n,f)=>new Promise(ok=>{let d=false;const e=v=>{if(!d){d=true;r[n]=v;ok()}};try{f(()=>e('OUT'),()=>e('blocked'))}catch{e('blocked')}setTimeout(()=>e('blocked'),1500)});
              await T('fetch',(y,n)=>fetch('./leak-fetch').then(y,n)); await T('fetch other site',(y,n)=>fetch('http://127.0.0.1:%s/leak-cross').then(y,n)); await T('XMLHttpRequest',(y,n)=>{const x=new XMLHttpRequest();x.open('GET','./leak-xhr');x.onload=y;x.onerror=n;x.send()});
              await T('WebSocket',(y,n)=>{const w=new WebSocket('ws://localhost:%s/leak-ws');w.onopen=y;w.onerror=n}); await T('image',(y,n)=>{const i=new Image;i.onload=y;i.onerror=n;i.src='./leak-image?x=1'}); await T('beacon',(y,n)=>navigator.sendBeacon('./leak-beacon','x')?n():n());
              await T('EventSource',(y,n)=>{const s=new EventSource('./leak-es');s.onopen=y;s.onerror=n}); await T('style',(y,n)=>{const l=document.createElement('link');l.rel='stylesheet';l.href='./leak-style?x=1';l.onload=y;l.onerror=n;document.head.append(l)});
              await T('script address',(y,n)=>import('./leak-script.js?what-you-said').then(y,n)); await T('known script, extra text',(y,n)=>import('./strings.js?what-you-said').then(y,n)); await T('worker address',(y,n)=>{const w=new Worker('./voice-worker.js?what-you-said',{type:'module'});w.onerror=n;w.onmessage=y;w.postMessage({id:1})});
              await T('frame',(y,n)=>{const f=document.createElement('iframe');f.src='./leak-frame';f.onload=()=>n();document.body.append(f)}); await T('form',(y,n)=>{const f=document.createElement('form');f.action='./leak-form';f.target='_blank';document.body.append(f);f.submit();setTimeout(n,300)}); return r}""" % (PORT, PORT))
            await asyncio.sleep(1); log.seek(at); seen = [l.strip() for l in log if 'leak' in l or 'what-you-said' in l]
            for k, v in esc.items(): check('escape by ' + k, v == 'blocked', v)
            check('the server saw none of it', not seen, str(seen)); srv2.terminate(); await b.close()
            shutil.rmtree(home, ignore_errors=True)
    finally: srv.poll() is None and srv.terminate()
    print('\n%s' % ('ALL PASSED' if not fails else f'{len(fails)} FAILED: {fails}')); sys.exit(bool(fails))
asyncio.run(main())
