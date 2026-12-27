#!/usr/bin/env python3
"""How much each language uses each token, counted on Mozilla Common Voice sentences (CC0). The decoder uses it to stay in
the language you chose. Only these counts are kept, none of the sentences.
build_priors.py VOICE_SOURCE_DIR COMMON_VOICE/server/data OUT.js"""
import base64, collections, glob, json, math, random, sys
src, cv, out = sys.argv[1:4]; rng = random.Random(1)
score = {}
for l in open(src + '/bpe.vocab', encoding='utf-8'):
    p, s = l.rstrip('\n').rsplit('\t' if '\t' in l else ' ', 1); score[p] = float(s)
tokens = [l.rstrip('\n').rsplit(' ', 1)[0] for l in open(src + '/tokens.txt', encoding='utf-8') if l.strip()]; index = {t: i for i, t in enumerate(tokens)}
cache = {}
def bpe(w):
    if w not in cache:
        s = list(w)
        while len(s) > 1:
            k = max(range(len(s) - 1), key=lambda i: score.get(s[i] + s[i + 1], -1e9))
            if s[k] + s[k + 1] not in score: break
            s[k:k + 2] = [s[k] + s[k + 1]]
        cache[w] = s
    return cache[w]
LANGS = 'bg cs da de el en es et fi fr hr hu it lt lv mt nl pl pt ro ru sk sl sv uk'.split(); freq = {}
for l in LANGS:
    lines = [x for f in glob.glob(f'{cv}/{l}/*.txt') + (glob.glob(f'{cv}/sv-SE/*.txt') if l == 'sv' else []) for x in open(f, encoding='utf-8', errors='replace').read().split('\n') if x.strip()]
    rng.shuffle(lines); c = collections.Counter(t for x in lines[:60000] for w in x.split() for t in bpe('▁' + w) if t in index); n = sum(c.values())
    if n < 20000: raise SystemExit(f'{l}: too little text')
    freq[l] = {t: k / n for t, k in c.items()}; print(l, n, 'tokens counted')
EPS = 1e-5                                                      # below this a count is noise
top = {t: max(f.get(t, 0) for f in freq.values()) for t in tokens}
res = {}
for l in LANGS:                                                 # in quarters of a nat: how much less this language uses the token than the one that uses it most
    v = bytes(min(40, round(4 * max(0.0, math.log((top[t] + EPS) / (freq[l].get(t, 0) + EPS))))) for t in tokens); res[l] = base64.b64encode(v).decode()
open(out, 'w').write('// Made by tools/build_priors.py from Mozilla Common Voice sentences (CC0): counts only, no sentences.\nexport default ' + json.dumps(dict(unit=0.25, languages=res), separators=(',', ':')) + ';\n'); b = lambda l, t: base64.b64decode(res[l])[index[t]] / 4
print({t: (b('es', t), b('en', t)) for t in ('▁the', '▁did', '▁and', '▁que', '▁de', '▁he')})
