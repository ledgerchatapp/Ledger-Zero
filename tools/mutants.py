#!/usr/bin/env python3
"""Breaks one protection of the hand messages at a time. The tests must notice every one.
Not in the list: the header is covered twice, by the AES-GCM tag and by the signature, so removing one of them changes nothing visible. python3 tools/mutants.py"""
import os, shutil, subprocess, sys, tempfile
HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'hand'); src = open(HERE + '/src/lib.rs').read()
M = {
 'signature not checked': ('.expect("64 bytes"))).map_err(|_| Error::NotForUs)?;', '.expect("64 bytes"))).ok();'),
 'key kept after reading': ('self.ahead.remove(i); if at', 'if at'),
 'salt not in the key': ('expand(&step.key, b"note", salt, &mut k[..])', 'let _ = salt; expand(&step.key, b"note", &[], &mut k[..])'),
 'signature does not name the conversation': ('&self.id[..], head, content', '&[0u8; 48][..], head, content'),
 'both directions share one chain': ('(b"second", b"first")', '(b"first", b"second")'),
 'pairing does not cover the codes': ('.chain_update(hello).chain_update(answer)', '.chain_update(&hello[..2])'),
 'window without a limit': ('while self.inn.at < self.top + WINDOW', 'while self.inn.at < self.top + WINDOW + 1'),
 'skipped keys never dropped': ('while self.ahead.len() > KEPT { self.ahead.remove(0); }', ''),
 'low-order points accepted': ('x_wing::DecapsulationKeyRejectNonContrib::from', 'x_wing::DecapsulationKey::from', 'secret: x_wing::DecapsulationKeyRejectNonContrib', 'secret: x_wing::DecapsulationKey', 'self.secret.try_decapsulate(ct.try_into().map_err(|_| Error::Malformed)?).map_err(|_| Error::NotForUs)?', 'x_wing::Decapsulate::decapsulate(&self.secret, ct.try_into().map_err(|_| Error::Malformed)?)'),
 'old link of the chain kept': ('self.link = next;', 'let _ = &next;'),
}
bad = 0; d = tempfile.mkdtemp(); shutil.copytree(HERE, d + '/hand', ignore=shutil.ignore_patterns('target')); env = {**os.environ, 'CARGO_TARGET_DIR': os.environ.get('CARGO_TARGET_DIR', d + '/target') + '-mutants', 'RUSTFLAGS': '-Awarnings'}
for name, edits in M.items():
    s = src
    for a, b in zip(edits[::2], edits[1::2]):
        assert a in s, (name, a); s = s.replace(a, b)
    open(d + '/hand/src/lib.rs', 'w').write(s); r = subprocess.run(['cargo', 'test', '--release', '--test', 'hand'], cwd=d + '/hand', env=env, capture_output=True, text=True)
    built = 'running' in r.stdout; failed = [l.split()[1] for l in r.stdout.splitlines() if l.startswith('test ') and 'FAILED' in l]; ok = built and failed; bad += not ok
    print(('caught ' if ok else 'MISSED ' if built else 'DID NOT BUILD ') + name, '->', ', '.join(failed[:3]) or (r.stderr[-600:] if not built else ''))
shutil.rmtree(d); print('all caught' if not bad else f'{bad} missed'); sys.exit(bool(bad))
