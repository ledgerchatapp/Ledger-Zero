use ed25519_dalek::SigningKey;
use zero_hand::*;

fn pair() -> (Session, Session) {
    let ana = Hello::new().unwrap(); let (bruno, shown) = answer(ana.code()).unwrap(); let ana = ana.finish(&shown).unwrap();
    assert_eq!(ana.number(), bruno.number()); (ana, bruno)
}
fn key(n: u8) -> SigningKey { SigningKey::from_bytes(&[n; 32]) }
fn text(r: Read) -> String { match r { Read::Text(t) => t, Read::Part { have, of } => panic!("{have} of {of}") } }
fn one(s: &mut Session, t: &str) -> Vec<u8> { s.seal(t).unwrap().remove(0) }

#[test] fn both_ways() {
    let (mut a, mut b) = pair();
    for i in 0..200 { let t = format!("hola {i} 👋"); let n = one(&mut a, &t); assert_eq!(n.len(), 362); assert_eq!(text(b.open(&n).unwrap()), t); let n = one(&mut b, &t); assert_eq!(text(a.open(&n).unwrap()), t); }
}
#[test] fn sizes() { assert_eq!((HELLO_LEN, ANSWER_LEN, NOTE_LEN), (1250, 1154, 362)); }

/// Reading a note twice, or its key after it was read, gives nothing: whoever filmed the screen and steals the phone later is late.
#[test] fn a_read_note_cannot_be_opened_again_even_with_the_phone() {
    let (mut a, mut b) = pair(); let n = one(&mut a, "clave de la caja: 4471");
    b.open(&n).unwrap(); assert_eq!(b.open(&n), Err(Error::NotForUs));
    let mut stolen = Session::load(&b.save()).unwrap(); assert_eq!(stolen.open(&n), Err(Error::NotForUs));
    let mut writer = Session::load(&a.save()).unwrap(); assert_eq!(writer.open(&n), Err(Error::NotForUs));
}
#[test] fn every_changed_bit_is_refused_and_costs_nothing() {
    let (mut a, mut b) = pair(); let n = one(&mut a, "x");
    for i in 0..n.len() { for bit in 0..8 { let mut m = n.clone(); m[i] ^= 1 << bit; assert!(b.open(&m).is_err(), "byte {i} bit {bit}"); } }
    for cut in 0..n.len() { assert!(b.open(&n[..cut]).is_err()); }
    let mut longer = n.clone(); longer.push(0); assert!(b.open(&longer).is_err());
    assert_eq!(text(b.open(&n).unwrap()), "x");
}
/// Bruno holds every symmetric key of the group, so he can close a perfect note on Ana's chain. The signature inside is his.
#[test] fn nobody_writes_in_your_name() {
    let (ana, bruno) = (key(1), key(2)); let group = |me: u32, them: u32, k: &SigningKey, their: &SigningKey| Session::from_group(b"g", 7, &[9; 48], me, them, k.clone(), their.verifying_key().as_bytes()).unwrap();
    let mut reader = group(1, 0, &bruno, &ana); let forged = one(&mut group(0, 1, &bruno, &key(3)), "soy Ana"); let genuine = one(&mut group(0, 1, &ana, &bruno), "soy Ana");
    assert_eq!(forged[2..10], genuine[2..10], "same step of the same chain"); assert_eq!(reader.open(&forged), Err(Error::NotForUs)); assert_eq!(text(reader.open(&genuine).unwrap()), "soy Ana");
}
/// The same secret in another group or another epoch opens nothing, because the signature names both.
#[test] fn a_note_is_tied_to_its_group_and_epoch() {
    let (a, b) = (key(1), key(2)); let to = |g: &[u8], e| Session::from_group(g, e, &[9; 48], 1, 0, b.clone(), a.verifying_key().as_bytes()).unwrap(); let n = one(&mut Session::from_group(b"g", 7, &[9; 48], 0, 1, a.clone(), b.verifying_key().as_bytes()).unwrap(), "x");
    assert!(to(b"h", 7).open(&n).is_err() && to(b"g", 8).open(&n).is_err() && to(b"g", 7).open(&n).is_ok());
}
#[test] fn a_note_is_only_for_its_pairing() { let (mut a, _) = pair(); let (_, mut z) = pair(); assert_eq!(z.open(&one(&mut a, "x")), Err(Error::NotForUs)); }
#[test] fn your_own_note_shown_back_to_you_is_refused() { let (mut a, _b) = pair(); let n = one(&mut a, "x"); assert_eq!(a.open(&n), Err(Error::NotForUs)); }
#[test] fn out_of_order_and_lost_notes() {
    let (mut a, mut b) = pair(); let mut n: Vec<_> = (0..60).map(|i| one(&mut a, &format!("{i}"))).collect(); n.reverse();
    for (i, x) in n.iter().enumerate() { if i % 7 != 3 { assert_eq!(text(b.open(x).unwrap()), format!("{}", 59 - i)); } }
    for (i, x) in n.iter().enumerate() { assert_eq!(b.open(x).is_ok(), i % 7 == 3); }
}
#[test] fn the_window_is_bounded() {
    let (mut a, mut b) = pair(); let far: Vec<_> = (0..WINDOW + 1).map(|_| one(&mut a, "x")).collect();
    assert_eq!(b.open(&far[WINDOW as usize]), Err(Error::NotForUs)); b.open(&far[WINDOW as usize - 1]).unwrap(); b.open(&far[WINDOW as usize]).unwrap(); b.open(&far[0]).unwrap();
    for i in 0..4000 { let n = one(&mut a, "x"); if i % 10 == 0 { b.open(&n).unwrap(); } } assert!(b.save().len() < 20_000, "keys of notes nobody read pile up");
}
#[test] fn long_texts_in_any_order() {
    let (mut a, mut b) = pair(); let t = "ñandú ".repeat(200); let mut n = a.seal(&t).unwrap(); assert_eq!(n.len(), t.len().div_ceil(PART)); n.rotate_left(2);
    let last = n.pop().unwrap(); for (i, x) in n.iter().enumerate() { assert_eq!(b.open(x).unwrap(), Read::Part { have: i + 1, of: n.len() + 1 }); } assert_eq!(text(b.open(&last).unwrap()), t);
    assert_eq!(a.seal(""), Err(Error::Length)); assert_eq!(a.seal(&"x".repeat(PART * MAX_PARTS + 1)), Err(Error::Length)); assert_eq!(text(b.open(&one(&mut a, "sigue")).unwrap()), "sigue");
}
#[test] fn saving_and_loading_changes_nothing() {
    let (mut a, mut b) = pair(); for i in 0..30 { a = Session::load(&a.save()).unwrap(); b = Session::load(&b.save()).unwrap(); let n = one(&mut a, &format!("{i}")); if i % 5 != 0 { assert_eq!(text(b.open(&n).unwrap()), format!("{i}")); } }
    let s = b.save(); for cut in 0..s.len() { assert!(Session::load(&s[..cut]).is_err()); }
}
/// A phone restored from an old copy reuses a step. The salt keeps the two texts under two different keys.
#[test] fn an_old_copy_never_reuses_a_key() {
    let (a, mut b) = pair(); let old = a.save(); let (mut x, mut y) = (Session::load(&old).unwrap(), Session::load(&old).unwrap()); let (m, n) = (one(&mut x, "uno"), one(&mut y, "dos"));
    assert_eq!(m[2..10], n[2..10]); assert_ne!(m[10..26], n[10..26]); let xor: Vec<u8> = m[26..346].iter().zip(&n[26..346]).map(|(p, q)| p ^ q).collect(); assert!(xor[8..256].iter().filter(|b| **b == 0).count() < 16, "same keystream");
    assert_eq!(text(b.open(&m).unwrap()), "uno"); assert_eq!(b.open(&n), Err(Error::NotForUs));
}
#[test] fn pairing_refuses_changed_codes() {
    let h = Hello::new().unwrap(); let mut code = h.code().to_vec(); code[0] = 2; assert_eq!(answer(&code).err(), Some(Error::Version)); assert_eq!(answer(&code[..900]).err(), Some(Error::Version)); assert_eq!(answer(&h.code()[..900]).err(), Some(Error::Malformed));
    let (mut b, shown) = answer(h.code()).unwrap(); assert_eq!(Hello::new().unwrap().finish(h.code()).err(), Some(Error::Malformed));
    // One changed bit in the answer: the two sides end with different keys, so the first note is refused.
    let mut bad = shown.clone(); bad[500] ^= 1; let mut a = h.finish(&bad).unwrap(); assert_ne!(a.number(), b.number()); assert_eq!(b.open(&one(&mut a, "x")), Err(Error::NotForUs));
}
/// A low-order X25519 point would remove the classical half of the exchange. It is refused.
#[test] fn low_order_points_are_refused() { let h = Hello::new().unwrap(); let (_, mut s) = answer(h.code()).unwrap(); s[2 + 1088..2 + 1120].fill(0); assert_eq!(h.finish(&s).err(), Some(Error::NotForUs)); }
#[test] fn random_bytes_never_panic() {
    let (_, mut b) = pair(); let mut x = 7u64; for len in (0..1300).step_by(3) { let mut v: Vec<u8> = (0..len).map(|_| { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x as u8 }).collect(); for k in 0..4 { if v.len() > 1 { v[0] = 1; v[1] = k; } let _ = b.open(&v); let _ = answer(&v); let _ = Session::load(&v); if len % 90 == 0 { let _ = Hello::new().unwrap().finish(&v); } } }
}
