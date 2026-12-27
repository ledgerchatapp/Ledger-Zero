//! Hand-carried messages. Two people pair once, face to face, and from then on pass sealed notes by QR with no network.
//!
//! Nothing here is a new cipher. Pairing is one X-Wing key exchange (X25519 + ML-KEM-768), carried by two QR codes that
//! each person reads from the other's screen. Each direction then has one HKDF-SHA-384 chain. Every note takes one step
//! of the chain, uses its key once and erases it. Notes are closed with AES-256-GCM and signed inside with Ed25519.
//!
//! In Ledger Chat there is no pairing: the chain comes from the epoch secret of the MLS group (`Session::from_group`).
#![forbid(unsafe_code)]

use aes_gcm::{Aes256Gcm, KeyInit, aead::{Aead, Payload}};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use hkdf::Hkdf;
use sha2::{Digest, Sha384};
use x_wing::{CIPHERTEXT_SIZE, Decapsulator, ENCAPSULATION_KEY_SIZE, Encapsulate, EncapsulationKey, KeyExport, TryDecapsulate};
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

#[cfg(target_arch = "wasm32")]
mod web;

pub const VERSION: u8 = 1;
pub const HELLO_LEN: usize = 2 + ENCAPSULATION_KEY_SIZE + 32;
pub const ANSWER_LEN: usize = 2 + CIPHERTEXT_SIZE + 32;
/// Every note is this long, whatever it says.
pub const NOTE_LEN: usize = HEAD + CONTENT + SIG + TAG;
const HEAD: usize = 2 + HINT + SALT;
const HINT: usize = 8;
const SALT: usize = 16;
const CONTENT: usize = 256;
const SIG: usize = 64;
const TAG: usize = 16;
/// Text that fits in one note, in bytes. Longer texts take several notes, up to `MAX_PARTS`.
pub const PART: usize = CONTENT - 4;
pub const MAX_PARTS: usize = 8;
/// How many notes of the other person may be missing before pairing again.
pub const WINDOW: u32 = 64;
const KEPT: usize = 256;
const K_HELLO: u8 = 1;
const K_ANSWER: u8 = 2;
const K_NOTE: u8 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// Not one of our codes, or cut short.
    Malformed,
    /// Made by a newer or older version.
    Version,
    /// Belongs to another person or another pairing, was changed on the way, or was read already.
    NotForUs,
    /// The text is empty or longer than `PART * MAX_PARTS`.
    Length,
    /// The device gave no randomness.
    Random,
}
type Result<T> = core::result::Result<T, Error>;

fn random<const N: usize>() -> Result<[u8; N]> { let mut b = [0; N]; getrandom::fill(&mut b).map_err(|_| Error::Random)?; Ok(b) }
fn expand(prk: &[u8; 48], label: &[u8], more: &[u8], out: &mut [u8]) {
    Hkdf::<Sha384>::from_prk(prk).expect("48 bytes").expand_multi_info(&[b"ledger-zero hand v1 ", label, more], out).expect("short output");
}

/// One direction of a conversation. Moving forward erases the way back.
#[derive(Zeroize, ZeroizeOnDrop)]
struct Chain { link: [u8; 48], at: u32 }
#[derive(Zeroize, ZeroizeOnDrop)]
struct Step { at: u32, hint: [u8; HINT], key: [u8; 48] }
impl Chain {
    fn new(root: &[u8; 48], who: &[u8]) -> Self { let mut link = [0; 48]; expand(root, b"chain", who, &mut link); Self { link, at: 0 } }
    fn step(&mut self) -> Step {
        let mut s = Step { at: self.at, hint: [0; HINT], key: [0; 48] }; let mut next = [0; 48];
        expand(&self.link, b"hint", &[], &mut s.hint); expand(&self.link, b"key", &[], &mut s.key); expand(&self.link, b"next", &[], &mut next);
        self.link.zeroize(); self.link = next; next.zeroize(); self.at += 1; s
    }
}

/// The first person's half of a pairing, waiting for the answer. Erased when it is used or dropped.
pub struct Hello { secret: x_wing::DecapsulationKeyRejectNonContrib, signer: SigningKey, shown: Vec<u8> }

impl Hello {
    pub fn new() -> Result<Self> {
        let secret = x_wing::DecapsulationKeyRejectNonContrib::from(*Zeroizing::new(random::<32>()?)); let signer = SigningKey::from_bytes(&*Zeroizing::new(random::<32>()?));
        let shown = [&[VERSION, K_HELLO][..], &secret.encapsulation_key().to_bytes(), signer.verifying_key().as_bytes()].concat();
        Ok(Self { secret, signer, shown })
    }
    /// What this phone shows.
    pub fn code(&self) -> &[u8] { &self.shown }
    /// The other phone answered. Both now hold the same session.
    pub fn finish(self, answer: &[u8]) -> Result<Session> {
        check(answer, K_ANSWER, ANSWER_LEN)?; let (ct, theirs) = answer[2..].split_at(CIPHERTEXT_SIZE);
        let mut shared = self.secret.try_decapsulate(ct.try_into().map_err(|_| Error::Malformed)?).map_err(|_| Error::NotForUs)?;
        let s = Session::paired(&shared, &self.shown, answer, self.signer.clone(), theirs, true); shared.zeroize(); s
    }
}

/// The second person reads the first code, and gets the session and the code to show back.
pub fn answer(hello: &[u8]) -> Result<(Session, Vec<u8>)> {
    check(hello, K_HELLO, HELLO_LEN)?; let (pk, theirs) = hello[2..].split_at(ENCAPSULATION_KEY_SIZE);
    let pk = EncapsulationKey::try_from(pk).map_err(|_| Error::Malformed)?; let (ct, mut shared) = pk.encapsulate();
    let signer = SigningKey::from_bytes(&*Zeroizing::new(random::<32>()?));
    let shown = [&[VERSION, K_ANSWER][..], &ct, signer.verifying_key().as_bytes()].concat();
    let s = Session::paired(&shared, hello, &shown, signer, theirs, false); shared.zeroize(); Ok((s?, shown))
}

fn check(b: &[u8], kind: u8, len: usize) -> Result<()> {
    if b.len() < 2 || b[1] != kind { return Err(Error::Malformed); }
    if b[0] != VERSION { return Err(Error::Version); }
    if b.len() != len { return Err(Error::Malformed); }
    Ok(())
}

/// A finished text, or how much of a long one has arrived.
#[derive(Debug, PartialEq, Eq)]
pub enum Read { Text(String), Part { have: usize, of: usize } }

pub struct Session {
    id: [u8; 48], me: SigningKey, them: VerifyingKey, out: Chain, inn: Chain,
    /// Steps of the other person not used yet: skipped ones first, then the next `WINDOW`.
    ahead: Vec<Step>, top: u32, partial: Vec<(u32, Vec<Option<Vec<u8>>>)>,
}

impl Session {
    fn paired(shared: &[u8], hello: &[u8], answer: &[u8], me: SigningKey, them: &[u8], first: bool) -> Result<Self> {
        let id: [u8; 48] = Sha384::new().chain_update(b"ledger-zero pair v1").chain_update(hello).chain_update(answer).finalize().into();
        let (mut prk, _) = Hkdf::<Sha384>::extract(Some(&id), shared); let mut root: [u8; 48] = prk.as_slice().try_into().expect("48 bytes"); prk.as_mut_slice().zeroize();
        let (mine, yours): (&[u8], &[u8]) = if first { (b"first", b"second") } else { (b"second", b"first") };
        let s = Self::build(id, &root, mine, yours, me, them); root.zeroize(); s
    }
    /// For MLS: `secret` is the exporter secret of the epoch, asked for once and erased by the library. `me` and `them` are
    /// the leaf numbers of the two devices, and the keys are the ones the group already knows.
    pub fn from_group(group: &[u8], epoch: u64, secret: &[u8; 48], me: u32, them: u32, signer: SigningKey, their_key: &[u8]) -> Result<Self> {
        if me == them { return Err(Error::Malformed); }
        let id: [u8; 48] = Sha384::new().chain_update(b"ledger-zero group v1").chain_update(epoch.to_be_bytes()).chain_update(group).finalize().into();
        Self::build(id, secret, &me.to_be_bytes(), &them.to_be_bytes(), signer, their_key)
    }
    fn build(id: [u8; 48], root: &[u8; 48], mine: &[u8], yours: &[u8], me: SigningKey, them: &[u8]) -> Result<Self> {
        let them = VerifyingKey::from_bytes(them.try_into().map_err(|_| Error::Malformed)?).map_err(|_| Error::Malformed)?;
        if them.is_weak() || them == me.verifying_key() { return Err(Error::Malformed); }
        let mut s = Self { id, me, them, out: Chain::new(root, mine), inn: Chain::new(root, yours), ahead: Vec::new(), top: 0, partial: Vec::new() }; s.refill(); Ok(s)
    }
    fn refill(&mut self) { while self.inn.at < self.top + WINDOW { let s = self.inn.step(); self.ahead.push(s); } while self.ahead.len() > KEPT { self.ahead.remove(0); } }

    /// Six digits that both phones show after pairing. It catches a mistake, such as reading the wrong screen. It is too
    /// short to stop someone who controls what both people see.
    pub fn number(&self) -> u32 { u32::from_be_bytes([0, self.id[0], self.id[1], self.id[2]]) % 1_000_000 }

    fn to_sign(&self, head: &[u8], content: &[u8]) -> Vec<u8> { [b"ledger-zero note v1", &self.id[..], head, content].concat() }

    /// Closes a text. Each note is a separate code of `NOTE_LEN` bytes. Show the same bytes again as often as needed.
    pub fn seal(&mut self, text: &str) -> Result<Vec<Vec<u8>>> {
        let parts: Vec<&[u8]> = text.as_bytes().chunks(PART).collect(); if parts.is_empty() || parts.len() > MAX_PARTS { return Err(Error::Length); }
        let salts = parts.iter().map(|_| random::<SALT>()).collect::<Result<Vec<_>>>()?;           // before any key is spent
        Ok(parts.iter().zip(&salts).enumerate().map(|(i, (p, salt))| {
            let mut content = Zeroizing::new([0u8; CONTENT]); content[0] = i as u8; content[1] = parts.len() as u8; content[2..4].copy_from_slice(&(p.len() as u16).to_be_bytes()); content[4..4 + p.len()].copy_from_slice(p);
            let step = self.out.step(); let head = [&[VERSION, K_NOTE][..], &step.hint, salt].concat(); let sig = self.me.sign(&self.to_sign(&head, &content[..]));
            let inside = Zeroizing::new([&content[..], &sig.to_bytes()].concat());
            [&head[..], &cipher(&step, salt).encrypt(&[0u8; 12].into(), Payload { msg: &inside, aad: &head }).expect("in memory")].concat()
        }).collect())
    }

    /// Opens a note. Nothing changes unless it is genuine; when it is, its key is erased before the text is returned.
    pub fn open(&mut self, note: &[u8]) -> Result<Read> {
        check(note, K_NOTE, NOTE_LEN)?; let (head, closed) = note.split_at(HEAD); let salt: &[u8; SALT] = head[2 + HINT..].try_into().expect("16 bytes");
        let i = self.ahead.iter().position(|s| s.hint == head[2..2 + HINT]).ok_or(Error::NotForUs)?;
        let inside = Zeroizing::new(cipher(&self.ahead[i], salt).decrypt(&[0u8; 12].into(), Payload { msg: closed, aad: head }).map_err(|_| Error::NotForUs)?);
        let (content, sig) = inside.split_at(CONTENT);
        self.them.verify_strict(&self.to_sign(head, content), &Signature::from_bytes(sig.try_into().expect("64 bytes"))).map_err(|_| Error::NotForUs)?;
        let (n, of, len) = (content[0] as usize, content[1] as usize, u16::from_be_bytes([content[2], content[3]]) as usize);
        let at = self.ahead[i].at; if of == 0 || of > MAX_PARTS || n >= of || len == 0 || len > PART || at < n as u32 { return Err(Error::Malformed); }
        self.ahead.remove(i); if at + 1 > self.top { self.top = at + 1; self.refill(); }
        let first = at - n as u32; let k = self.partial.iter().position(|p| p.0 == first).unwrap_or_else(|| { if self.partial.len() == 16 { self.partial.remove(0); } self.partial.push((first, vec![None; of])); self.partial.len() - 1 });
        let slots = &mut self.partial[k].1; if slots.len() != of { return Err(Error::Malformed); }
        slots[n] = Some(content[4..4 + len].to_vec()); let have = slots.iter().flatten().count(); if have < of { return Ok(Read::Part { have, of }); }
        let bytes = self.partial.remove(k).1.into_iter().flatten().flatten().collect(); String::from_utf8(bytes).map(Read::Text).map_err(|_| Error::Malformed)
    }

    /// Everything needed to continue later. Replace the old copy and erase it: whoever has it can read what comes next.
    pub fn save(&self) -> Zeroizing<Vec<u8>> {
        let mut b = Zeroizing::new(Vec::with_capacity(400 + self.ahead.len() * 60)); b.push(VERSION); b.extend(&self.id); b.extend(self.me.as_bytes()); b.extend(self.them.as_bytes());
        for c in [&self.out, &self.inn] { b.extend(&c.link); b.extend(c.at.to_be_bytes()); } b.extend(self.top.to_be_bytes()); b.extend((self.ahead.len() as u16).to_be_bytes());
        for s in &self.ahead { b.extend(s.at.to_be_bytes()); b.extend(&s.hint); b.extend(&s.key); } b
    }
    /// Unfinished long texts are not kept: their notes have to be shown again from the start of a new `seal`.
    pub fn load(b: &[u8]) -> Result<Self> {
        let mut r = b; let mut take = |n: usize| -> Result<&[u8]> { if r.len() < n { return Err(Error::Malformed); } let (a, z) = r.split_at(n); r = z; Ok(a) }; let u32_ = |b: &[u8]| u32::from_be_bytes(b.try_into().expect("4 bytes"));
        if take(1)?[0] != VERSION { return Err(Error::Version); }
        let id = take(48)?.try_into().expect("48"); let me = SigningKey::from_bytes(take(32)?.try_into().expect("32")); let them = VerifyingKey::from_bytes(take(32)?.try_into().expect("32")).map_err(|_| Error::Malformed)?;
        let mut chain = || -> Result<Chain> { Ok(Chain { link: take(48)?.try_into().expect("48"), at: u32_(take(4)?) }) }; let (out, inn) = (chain()?, chain()?);
        let top = u32_(take(4)?); let n = u16::from_be_bytes(take(2)?.try_into().expect("2")) as usize; if n > KEPT || inn.at != top.saturating_add(WINDOW) { return Err(Error::Malformed); }
        let ahead = (0..n).map(|_| Ok(Step { at: u32_(take(4)?), hint: take(HINT)?.try_into().expect("8"), key: take(48)?.try_into().expect("48") })).collect::<Result<_>>()?;
        if !r.is_empty() { return Err(Error::Malformed); } Ok(Self { id, me, them, out, inn, ahead, top, partial: Vec::new() })
    }
}

/// The key of a note depends on its random salt too: a phone restored from an old copy never closes two texts with one key.
fn cipher(step: &Step, salt: &[u8; SALT]) -> Aes256Gcm { let mut k = Zeroizing::new([0u8; 32]); expand(&step.key, b"note", salt, &mut k[..]); Aes256Gcm::new(&(*k).into()) }
