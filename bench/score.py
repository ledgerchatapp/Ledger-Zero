#!/usr/bin/env python3
"""Scores transcripts: python3 bench/score.py [bench/results]      pip install jiwer whisper-normalizer num2words
Every engine's text goes through the same clean-up: OpenAI's normaliser for English; elsewhere lower case, no marks, ё as е,
and figures written out. Each file is id <tab> seconds of audio <tab> seconds of work <tab> text. references.tsv has the truth."""
import glob, os, re, sys, unicodedata
import jiwer
from num2words import num2words
from whisper_normalizer.english import EnglishTextNormalizer
EN = EnglishTextNormalizer(); D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results')
def norm(t, lang):
    if lang == 'en': return EN(t)
    t = unicodedata.normalize('NFKC', t).lower().replace('ё', 'е'); t = re.sub(r'(\d)[  .,](?=\d{3}\b)', r'\1', t)
    t = re.sub(r'\d+', lambda m: ' ' + num2words(int(m.group()), lang=lang) + ' ', t).replace('ё', 'е')
    return ' '.join(''.join(' ' if unicodedata.category(c)[0] in 'PSZC' else c for c in t).split())
truth = {tuple(l.rstrip('\n').split('\t')[:2]): l.rstrip('\n').split('\t')[2] for l in open(D + '/references.tsv', encoding='utf-8')}
for f in sorted(glob.glob(D + '/*.*.tsv'), key=lambda f: (f.split('.')[-2], f)):
    engine, name = os.path.basename(f)[:-4].rsplit('.', 1); ref, hyp, audio, work = [], [], 0, 0
    for l in open(f, encoding='utf-8'):
        k, a, w, text = l.rstrip('\n').split('\t', 3); ref.append(norm(truth[(name, k)], name[:2])); hyp.append(norm(text, name[:2])); audio += float(a); work += float(w)
    print(f'{name:12s} {engine:10s} {len(ref):4d} clips  {audio/60:5.1f} min  words wrong {jiwer.wer(ref, hyp)*100:5.1f}%  letters wrong {jiwer.cer(ref, hyp)*100:5.1f}%  {audio/work:5.1f}x real time')
