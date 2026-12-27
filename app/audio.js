/** Any recording the browser can play, as 16 kHz mono. Decoding happens inside the browser; nothing is uploaded. */
export async function toPcm(buffer) {
  const c = new OfflineAudioContext(1, 16000, 16000), a = await c.decodeAudioData(buffer);
  if (a.duration < 0.2) throw Error('empty');
  const o = new OfflineAudioContext(1, Math.ceil(a.duration * 16000), 16000), s = o.createBufferSource(); s.buffer = a; s.connect(o.destination); s.start();
  return (await o.startRendering()).getChannelData(0);
}
/** Records until `stop()`. Returns a promise of the bytes. */
export async function record() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: false } }), r = new MediaRecorder(stream), parts = [];
  r.ondataavailable = (e) => parts.push(e.data); const done = new Promise((ok) => { r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); ok(new Blob(parts).arrayBuffer()); }; }); r.start();
  return { stop: () => { r.stop(); return done; } };
}
