#!/bin/sh
# Compiles the hand messages for the browser and writes hand/web/. Needs: rustup target add wasm32-unknown-unknown, wasm-bindgen-cli 0.2.131
set -e; cd "$(dirname "$0")/../hand"; T="${CARGO_TARGET_DIR:-target}"
"${CARGO:-cargo}" build --release --lib --target wasm32-unknown-unknown
"${WASM_BINDGEN:-wasm-bindgen}" --target web --no-typescript --out-dir web "$T/wasm32-unknown-unknown/release/zero_hand.wasm"
# The room may not fetch anything, not even its own files, so the program travels inside a script.
node -e "const f=require('fs');f.writeFileSync('web/zero_hand_wasm.js','export default Uint8Array.from(atob(\"'+f.readFileSync('web/zero_hand_bg.wasm','base64')+'\"),(c)=>c.charCodeAt(0));\n');f.unlinkSync('web/zero_hand_bg.wasm')"
ls -l web
