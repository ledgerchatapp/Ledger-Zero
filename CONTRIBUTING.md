# Contributing

Thank you for helping. What helps most now is what we cannot do alone: a real phone, a language you speak, a noisy recording that it gets wrong.

**Found a vulnerability?** Do not open an issue. [SECURITY.md](SECURITY.md) says how to report it in private, and what we want people to attack.

## Set it up

You need Node 22, Python 3 and Rust. [Try it](README.md#try-it) builds the site.

## Before a pull request

CI runs these, and all of them have to pass:

```sh
npm ci
npm test
(cd hand && cargo test --release --locked)
python3 tools/mutants.py
```

If you touch the room, the installer or the notes, run the two browser tests of [Check it yourself](README.md#check-it-yourself) too. CI does not run them.

## The rules

1. **The room opens no connection.** `connect-src 'none'` stays, for the page and for its workers.
2. **A number is measured or it is not there.** Say how, on what, and what it does not prove, as [docs/BENCHMARK.md](docs/BENCHMARK.md) does.
3. **A key is used once and erased.** A change to the notes changes [docs/SPEC.md](docs/SPEC.md), and `tools/mutants.py` when it adds a protection.
4. **No GPL code and no model without its licence read.** Add it to [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
5. **Do not send a recording of somebody who has not agreed.** What you send here is public.

What you contribute is under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE), unless you say otherwise.

Questions: `help@ledgerchat.org`
