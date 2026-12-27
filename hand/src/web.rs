//! What the web page calls. It keeps no secrets: the page stores `save()` and gives it back.
use crate::*;
use wasm_bindgen::prelude::*;

fn js(e: Error) -> JsError { JsError::new(match e { Error::Malformed => "malformed", Error::Version => "version", Error::NotForUs => "not-for-us", Error::Length => "length", Error::Random => "random" }) }

#[wasm_bindgen] pub struct Pairing(Option<Hello>);
#[wasm_bindgen] impl Pairing {
    #[wasm_bindgen(constructor)] pub fn new() -> core::result::Result<Pairing, JsError> { Ok(Self(Some(Hello::new().map_err(js)?))) }
    pub fn code(&self) -> Vec<u8> { self.0.as_ref().map(|h| h.code().to_vec()).unwrap_or_default() }
    pub fn finish(&mut self, answer: &[u8]) -> core::result::Result<Talk, JsError> { check(answer, K_ANSWER, ANSWER_LEN).map_err(js)?; Ok(Talk(self.0.take().ok_or(js(Error::NotForUs))?.finish(answer).map_err(js)?)) }
}
#[wasm_bindgen] pub struct Answer { talk: Option<Talk>, code: Vec<u8> }
#[wasm_bindgen] impl Answer {
    #[wasm_bindgen(constructor)] pub fn new(hello: &[u8]) -> core::result::Result<Answer, JsError> { let (s, code) = crate::answer(hello).map_err(js)?; Ok(Self { talk: Some(Talk(s)), code }) }
    pub fn code(&self) -> Vec<u8> { self.code.clone() }
    pub fn talk(&mut self) -> Option<Talk> { self.talk.take() }
}
#[wasm_bindgen] pub struct Talk(Session);
#[wasm_bindgen] impl Talk {
    pub fn load(b: &[u8]) -> core::result::Result<Talk, JsError> { Ok(Self(Session::load(b).map_err(js)?)) }
    pub fn save(&self) -> Vec<u8> { self.0.save().to_vec() }
    pub fn number(&self) -> String { format!("{:06}", self.0.number()) }
    /// All the notes of one text, one after another, `362` bytes each.
    pub fn seal(&mut self, text: &str) -> core::result::Result<Vec<u8>, JsError> { Ok(self.0.seal(text).map_err(js)?.concat()) }
    /// The text, or nothing while parts are missing.
    pub fn open(&mut self, note: &[u8]) -> core::result::Result<Option<String>, JsError> { Ok(match self.0.open(note).map_err(js)? { Read::Text(t) => Some(t), Read::Part { .. } => None }) }
}
