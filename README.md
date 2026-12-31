<div align="center">

# Ledger Zero

**Your phone understands a voice note, translates it, and warns you if it smells like a scam. With the internet off.**

by [Ledger Chat](https://ledgerchat.org)

[![Connections the app can open: 0](https://img.shields.io/badge/connections_the_app_can_open-0-c8fa00?style=flat-square&labelColor=141900)](#check-it-yourself)
[![Voice: 25 languages](https://img.shields.io/badge/voice-25_languages-141900?style=flat-square&labelColor=626554)](#against-telegrams-model)
[![Notes by hand: post-quantum](https://img.shields.io/badge/notes_by_hand-X25519_+_ML--KEM--768-141900?style=flat-square&labelColor=626554)](docs/SPEC.md)
[![External review: none yet](https://img.shields.io/badge/external_review-none_yet-8f5b00?style=flat-square&labelColor=626554)](SECURITY.md)
[![Licence: MIT or Apache 2.0](https://img.shields.io/badge/licence-MIT_or_Apache_2.0-141900?style=flat-square&labelColor=626554)](#licence)

</div>

> [!IMPORTANT]
> **Version 0.1, 27 December 2026.** It runs, and every number below was measured. It has **not been tested on a real phone yet**, and no outside expert has reviewed it. It is not part of the Ledger Chat app yet.

<img src="docs/room.png" alt="The app reads a Russian message in English and warns: Stop. This looks like a scam." width="720">

*A real run. Look at the translation: Russian «send me the code» came out as «they're gonna send me the code». The warning still caught it, because it reads the original too.*

## What it does

| | How | State |
|---|---|---|
| **Hear** | Voice to text in 25 languages. Words the model was not sure about are underlined | Works in a desktop browser |
| **Read** | Translation with Mozilla's Firefox models, in steps through English when needed | Works in a desktop browser |
| **Warn** | 20 scam signals in eight languages, looked for in the original **and** in the translation | Works, and misses a lot: [see how much](docs/BENCHMARK.md#scam-warnings) |
| **Act** | Pulls out money, phones, links, accounts, wallets and dates. Saves the date to your calendar | Works in a desktop browser |
| **Pass it on** | Two phones pair face to face, then pass sealed notes from screen to camera | Works between two browsers |

## Against Telegram's model

In December 2026 Telegram published [TinyASR](https://github.com/dkaraush/tinyasr): voice to text on the phone, in about 32 MB per group of languages. It is very good work. We ran both on the same recordings.

| | Ledger Zero | TinyASR |
|---|---:|---:|
| English, words wrong | **1.6 %** | 5.0 % |
| English with loud noise, words wrong | **4.4 %** | 6.8 % |
| Spanish, words wrong | **11.3 %** | 12.2 % |
| Russian, words wrong | **5.5 %** | 7.1 % |
| Russian with loud noise, words wrong | 28.0 % | **16.9 %** |
| Download for one group of languages | 347 MB | **32 MB** |
| Download for all 25 languages | **347 MB** | 352 MB |
| Languages in total | 25 | **75** |
| Highest memory | 1.3 to 1.8 GB | **about 0.1 GB** |
| Translates, warns about scams, passes notes by hand | **Yes** | It is a voice model, not an app |

The best of each row is in bold. TinyASR is also much faster. How we measured, what these numbers do not prove, and the transcripts: [docs/BENCHMARK.md](docs/BENCHMARK.md).

## Try it

You need Node 22, Python 3 and about 3 GB of free disk. The site is plain static files.

```sh
git clone https://github.com/ledgerchatapp/Ledger-Zero && cd Ledger-Zero
sh tools/setup.sh ru-en en-es          # libraries, voice model, and the translations you want
node tools/serve.mjs dist/site         # then open http://localhost:8080/setup.html
```

Install the voice on the setup page, open the room, and turn on airplane mode.

## Check it yourself

The room is a page that the browser itself forbids to connect anywhere (`connect-src 'none'`), and so are its workers. Only the setup page can download, and it never sees a voice note.

```sh
npm test                                                     # the voice pipeline, the warnings, the codes
(cd hand && cargo test --release) && python3 tools/mutants.py # attacks on the notes, then ten sabotages the tests must notice
python3 tests/hand.py dist/site                              # two browsers with no network pair and pass notes
python3 tests/room.py dist/site russian.wav english.wav      # installs, cuts the network, reads, and tries to escape 13 ways
```

## How it works

**The model travels small and works fast.** We start from NVIDIA's open Parakeet and cut its 608 million weights to 4 bits, choosing for each block of 64 the scale that loses least. That halves the download. Browsers multiply 8-bit numbers much faster than 4-bit ones, so the phone writes its own 8-bit copy when it installs. The model is loaded in six parts, so it is never in memory twice. Light mode reads the 4-bit weights as they are and keeps one engine open at a time.

**It notices when it is slipping.** With an accent or other voices around, the model can jump to English in the middle of a sentence. Our decoder knows how much each language uses each syllable, measures how hard the model is pulling away from the language you chose, and listens again when it does.

**The warning cannot be lost in translation.** Translators make mistakes, as the picture above shows. The rules read both versions, and a signal in either one counts.

**Notes that a recording cannot open later.** Pairing is one X-Wing exchange, X25519 with ML-KEM-768. Each note uses a key once and erases it. Whoever films the screen and steals the phone afterwards is late. The full rules and what they do not cover: [docs/SPEC.md](docs/SPEC.md).

## What comes next

- [ ] Real phones: time, camera distance and, above all, memory. A page uses up to 1.8 GB, or 1.3 GB in light mode
- [ ] Better scam warnings: the rules miss more than half
- [ ] Beat TinyASR where it still wins: Russian with loud noise, languages outside these 25, speed, and size for one language
- [ ] Outside review of the notes
- [ ] Notes inside Ledger Chat, with the keys of each conversation instead of pairing

## Contribute

Recordings, languages and tests on real phones help most. [CONTRIBUTING.md](CONTRIBUTING.md) says how. Found a way to break it? Report it in [private](SECURITY.md).

## Licence

[MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), as you prefer. The voice model is a changed version of NVIDIA Parakeet TDT 0.6B v3, CC-BY-4.0. Everything else we build on: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).

Ledger Zero is an independent open source project by Ledger Chat. It is not affiliated with Ledger SAS, Telegram, NVIDIA or Mozilla. We will never ask for your recovery phrase.
