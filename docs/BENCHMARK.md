# Measurements

Everything here was measured on 27 December 2026. The rows we lose are here too.

## Voice, against TinyASR

Share of words that come out wrong. Lower is better.

| Recordings | Ledger Zero | TinyASR | Best |
|---|---:|---:|---|
| English, clear: 167 clips, 24 minutes | **1.6 %** | 5.0 % | Ledger Zero |
| English, loud noise (5 dB): 80 clips | **4.4 %** | 6.8 % | Ledger Zero |
| Spanish, people reading books: 25 clips, 18 minutes | **11.3 %** | 12.2 % | Ledger Zero, by little |
| Russian, clear: 20 clips | **5.5 %** | 7.1 % | Ledger Zero |
| Russian, loud noise (5 dB): 20 clips | 28.0 % | **16.9 %** | **TinyASR, by a lot** |

**How.** The same recordings and the same clean-up of the text for both. TinyASR is its own program, commit `39021c5`, unmodified, in file mode with beam 4 and the language fixed. For English we ran two of its packs and show the better one in each row: en-es-it-pt for the clear clips, en-ru-uk for the noisy ones. Ours has the language fixed too, in fast mode. Both used two threads of the same two-core computer.

| Recordings | From | Licence |
|---|---|---|
| English | LibriSpeech, test-clean | CC BY 4.0 |
| Noise | MS-SNSD, mixed in at 5 dB | mixed by us |
| Russian | FLEURS, 20 clips | CC BY 4.0 |
| Spanish | Public readings of novels | not republished here |

You can recount the English and Russian rows from every transcript, ours and theirs: `python3 bench/score.py`. The Spanish texts are novels with an owner, so we publish only the two numbers.

**What to keep in mind**

- **Our decoder was tuned while looking at these same recordings.** That is how we chose the threshold that notices a jump to another language, and the second listen. A fair rematch needs recordings that nobody has used for tuning.
- **Twenty Russian clips are few.** One bad clip moves that row by a couple of points.
- **The Spanish reference texts have mistakes**, so both numbers in that row are higher than they should be.
- **Loud noise in Russian breaks us.** We tried three ways to fix it. The best one went from 28.0 % to 25.9 %, which was not worth its cost, so none is in the app.
- Nobody outside the project has repeated these measurements.

## Size, speed and memory

| | Ledger Zero | TinyASR |
|---|---:|---:|
| Download for one group of languages | 347 MB | **about 32 MB** |
| Download for all 25 languages | **347 MB** | about 352 MB, without Maltese |
| Languages in total | 25 | **75** |
| Seconds of audio read per second | 3 to 5 | **26 to 56** |
| Highest memory | 1.3 to 1.8 GB, whole page with translation | **105 MB**, voice only |

Our 347 MB are the model. The engine that runs it adds about 4 MB.

If you need one language, little space or an old phone, TinyASR is the better choice today. Speed and memory are not a like-for-like race: ours ran as WebAssembly, the way a web page does, and theirs as a native program.

**Memory is our weakest point.** The page in Chromium on our two-core computer, with voice and two translation models. The clip is 5.9 seconds of Russian, read in Spanish:

| Mode | Highest memory | First clip | Next clips | How it works |
|---|---:|---:|---:|---|
| Fast | 1.8 GB | 6.1 s | 1.6 s | Everything stays open |
| Light | 1.3 GB | 8.3 s | 7.8 s | One engine at a time, opened again for each clip |

A phone may close a page that uses this much. **We have not tested a real phone.**

## Scam warnings

Twenty signals, written by hand in eight languages: English, Spanish, Russian, German, French, Italian, Portuguese and Romanian. Measured on the messages of [scamdb](https://github.com/nahuelsantos/scamdb) (CC BY 4.0, commit `df9ecf4`), in those languages.

| Messages | Scams it warned about | Safe messages it warned about |
|---|---:|---:|
| From 12 countries we did not look at while writing the rules: 200 scams, 160 safe | 44.5 % | 4.4 % |
| From the countries we looked at: 447 scams, 365 safe | 42.7 % | 6.0 % |
| Real messages quoted by victims and banks: 143 scams, 75 safe | 32.2 % | 14.7 % |

**It misses more than half.** Many of these messages are written to be hard, and rules only catch what they were told to look for. That is why a quiet result says «that does not prove it is safe» instead of saying that everything is fine.

## The closed room

`tests/room.py` installs everything in a real Chromium, switches off the server and the network, and then:

- reads a Russian voice note in Spanish, twice, and an English one;
- warns, in Spanish, about a scam written in Russian;
- tries to get data out in 13 ways, from `fetch` to a hidden frame. The browser stopped all 13, and the server saw nothing.

`tests/hand.py` pairs two browsers with no network, and a third one that films the screen opens nothing.

## Not measured

- Any real phone: time, memory, battery, and how far the camera can be from the screen.
- Safari and Firefox.
- The other 22 languages of the voice model, apart from one Italian clip. The original model has NVIDIA's own tests; our 4-bit version has not been checked in those languages.
- How good the translations are. They are Mozilla's models, unmodified.
- Attacks on the notes by an outside expert.
