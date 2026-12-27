#!/bin/sh
# Everything from zero: libraries, the voice model (489 MB down, about 4 minutes of work) and the site, ready to open.
#   sh tools/setup.sh ru-en en-es        choose translations: any of @langle/mt-* on npm
set -e; cd "$(dirname "$0")/.."; mkdir -p dist; N=sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8; SUM=45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d
npm ci; python3 -c 'import numpy, onnx' 2>/dev/null || python3 -m pip install --user numpy onnx
if [ ! -f dist/zero-voice-25/manifest.json ]; then
  [ -f "dist/$N.tar.bz2" ] || curl -fL -o "dist/$N.tar.bz2" "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$N.tar.bz2"
  echo "$SUM  dist/$N.tar.bz2" | { command -v sha256sum >/dev/null && sha256sum -c - || shasum -a 256 -c -; }
  tar xjf "dist/$N.tar.bz2" -C dist; python3 tools/build_model.py "dist/$N" dist/zero-voice-25; rm -r "dist/$N"
fi
node tools/site.mjs dist/zero-voice-25 dist/site "$@"; echo; echo "Now run: node tools/serve.mjs dist/site   and open http://localhost:8080/setup.html"
