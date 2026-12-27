# Security

**No outside expert has reviewed Ledger Zero.** Do not trust it with anything serious yet.

Found a problem? Please report it in private with **Security → Report a vulnerability** on this repository, not in a public issue.

## What we want people to attack

1. **The closed room.** `index.html` and `hand.html` may not open any connection. Get one byte out of them.
2. **The notes.** Open one without the key, write one in someone else's name, or make a phone reuse a key. The rules are in [docs/SPEC.md](docs/SPEC.md).
3. **The warnings.** Write a message, or a voice note, that makes a scam warning disappear.

## What we already know

- **Following a link.** A browser policy cannot stop a page from sending the whole tab somewhere else. Code that was already malicious could do that. The page has no links to other sites, and offline there is nowhere to go.
- **Trusting the site once.** The app comes from a web server. A dishonest server could send a different app at the next update. The version you have keeps working offline.
- **The phone itself.** Someone who controls the phone sees what you see.
- **The warnings are rules, not judgement.** They miss more than half of the scams written to be subtle: see [docs/BENCHMARK.md](docs/BENCHMARK.md). Silence is not proof of safety, and the app says so.
- **`unsafe-eval` in one worker.** Mozilla's translator needs it. That worker has no network either.
