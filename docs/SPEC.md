# Notes by hand, version 1

How two phones with no network pair once and then pass sealed notes. The code is in [`hand/`](../hand). It is new and has **no external review**.

## What it uses

| Job | Tool | Standard |
|---|---|---|
| Key exchange | X-Wing: X25519 and ML-KEM-768 together | [draft-connolly-cfrg-xwing-kem](https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/), FIPS 203 |
| Key chains | HKDF with SHA-384 | RFC 5869 |
| Closing a note | AES-256-GCM | NIST SP 800-38D |
| Signing a note | Ed25519, checked strictly | RFC 8032 |
| Text inside a QR | Base45 | RFC 9285 |

No cipher, signature or key exchange here is ours. What is ours is the order in which they are used, and that is what a reviewer should attack.

## Pairing, once, face to face

| Code | Bytes | Contents |
|---|---:|---|
| `hello` | 1,250 | version `1`, kind `1`, X-Wing public key (1,216), Ed25519 key (32) |
| `answer` | 1,154 | version `1`, kind `2`, X-Wing ciphertext (1,120), Ed25519 key (32) |

```text
id   = SHA-384("ledger-zero pair v1" ‖ hello ‖ answer)
root = HKDF-Extract(salt = id, key = X-Wing shared secret)
```

Each person reads the code from the other's screen. That is what authenticates the pairing. Both keys are new for each pairing, and an X25519 result of zero is refused. Both phones show six digits taken from `id`. They catch a mistake, such as reading the wrong screen. They are too short to stop someone who controls what both people see.

Inside a Ledger Chat group there is no pairing: `root` is the secret of the MLS epoch, asked for once with `safe_export_secret`, and `id` covers the group and the epoch (`Session::from_group`).

## One chain in each direction

```text
link₀   = Expand(root,  "chain" ‖ who writes)      who: "first" / "second", or the leaf number in a group
hintₙ   = Expand(linkₙ, "hint")   8 bytes
keyₙ    = Expand(linkₙ, "key")   48 bytes
linkₙ₊₁ = Expand(linkₙ, "next")  48 bytes, and linkₙ is erased
```

Every label starts with `ledger-zero hand v1 `. The reader works out the next 64 hints in advance, so opening a note is a search in a table. The key of a note is erased before its text is returned. Keys of notes that were skipped are kept, 256 at most.

## A note: always 362 bytes

| Piece | Bytes | |
|---|---:|---|
| Version and kind | 2 | visible, authenticated |
| `hint` | 8 | visible, authenticated |
| Random salt | 16 | visible, authenticated |
| Contents: part, parts, length, text, zeros | 256 | encrypted |
| Ed25519 signature over `"ledger-zero note v1" ‖ id ‖ the 26 visible bytes ‖ contents` | 64 | encrypted |
| AES-GCM tag | 16 | |

`note key = Expand(keyₙ, "note" ‖ salt)`, nonce zero, because each key closes one note. A text of up to 252 bytes takes one note; up to 2,016 bytes take eight.

## QR codes

`0x5A ‖ 2 bytes of checksum ‖ index ‖ count ‖ up to 375 bytes`, in Base45. The checksum only puts pieces together; security does not depend on it. A note fits in one code, `hello` and `answer` take four each, shown in turn.

## What it is meant to give, and what checks it

| Property | Check |
|---|---|
| Filming a code today does not help a quantum computer later | Root key from X-Wing. By design; nobody can run this test |
| Filming a code and stealing either phone afterwards does not open it | `a_read_note_cannot_be_opened_again_even_with_the_phone`, `formal/pair_and_note.vp` |
| The other person cannot write in your name | `nobody_writes_in_your_name` |
| A note does not work in another pairing, group or epoch | `a_note_is_only_for_its_pairing`, `a_note_is_tied_to_its_group_and_epoch` |
| A changed bit is refused and costs nothing | `every_changed_bit_is_refused_and_costs_nothing`, all 2,896 of them |
| A phone restored from an old copy never closes two texts with one key | `an_old_copy_never_reuses_a_key` |

`tools/mutants.py` removes ten protections, one at a time, and the tests notice each one. `formal/check.sh` runs a bounded model (two sessions, Verifpal) and two broken versions of it, where the tool has to find the attack.

## What it does not give

- **It does not heal by itself.** Someone who copies the keys of a phone can read what comes later, until the two people pair again. Inside a Ledger Chat group, a new MLS epoch does that.
- **The signature is not post-quantum.** An outsider with a quantum computer would still need the symmetric key to forge a note. The other person in the pairing would not.
- **The other person can prove what you wrote.** The signature does not offer deniability.
- **The keys are stored in the browser without a password of their own.** Whoever unlocks the phone can use them.
- **A note that was read is not deleted from anyone's memory, or from a photo of the screen.**
