// Runs Mozilla's Bergamot translator. The engine asks for its own .wasm with fetch: it gets the stored copy and nothing else.
self.fetch = async (u) => {
  if (!String(u).endsWith('bergamot-translator-worker.wasm')) throw Error('no network in this room');
  const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('zero-v1');
  return new Response(await (await (await dir.getFileHandle('bergamot.wasm')).getFile()).arrayBuffer(), { headers: { 'content-type': 'application/wasm' } });
};
const load = self.importScripts.bind(self); self.importScripts = (u) => load('./vendor/' + String(u).split('/').pop());
importScripts('translator-worker.js');
