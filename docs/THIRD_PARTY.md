# What Ledger Zero is built on

The code in this repository is MIT or Apache 2.0. **There is no GPL code here.** TinyASR, which we measure ourselves against, is GPL-3.0: we ran it unmodified on our own machine and include none of it.

| Piece | Author | Licence | How it is used |
|---|---|---|---|
| [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | NVIDIA | CC-BY-4.0 | Voice model. **Changed by us:** weights cut to 4 bits, position table shortened. `tools/build_model.py` shows every step |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) | k2-fsa | Apache 2.0 | Its ONNX export of that model is our starting point. The app does not include its code |
| [ONNX Runtime Web](https://onnxruntime.ai) | Microsoft | MIT | Runs the model |
| [Bergamot translator](https://github.com/browsermt/bergamot-translator) and [Firefox Translations models](https://github.com/mozilla/translations) | Mozilla and the Bergamot project | MPL-2.0 | Translation, unmodified. Models come from the `@langle/mt-*` packages |
| [Common Voice sentences](https://github.com/common-voice/common-voice) | Mozilla and contributors | CC0 | Counted to learn which syllables each language uses. Only the counts are here |
| `x-wing`, `aes-gcm`, `hkdf`, `sha2` | RustCrypto | MIT or Apache 2.0 | Cryptography |
| `ed25519-dalek` | dalek-cryptography | BSD-3-Clause | Signatures |
| `jsQR`, `qrcode-generator` | Cosmo Wolfe, Kazuhiko Arase | Apache 2.0, MIT | Reading and drawing QR codes |

If you publish the voice model, keep the credit to NVIDIA and say that it was changed. CC-BY-4.0 asks for both.
