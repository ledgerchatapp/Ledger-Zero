// Model files live in the browser's private file system. The room reads them; only the setup page may write them.
const root = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('zero-v1', { create: true });
export async function has(name) { try { await (await root()).getFileHandle(name); return true; } catch { return false; } }
export async function read(name) { return (await (await (await root()).getFileHandle(name)).getFile()).arrayBuffer(); }
/** Some bytes of a file, without reading the rest. */
export async function slice(name, from, to) { return (await (await (await root()).getFileHandle(name)).getFile()).slice(from, to).arrayBuffer(); }
export async function writer(name) { return (await (await root()).getFileHandle(name, { create: true })).createWritable(); }
export async function write(name, data) { const w = await writer(name); await w.write(data); await w.close(); }
export async function remove(name) { try { await (await root()).removeEntry(name); } catch { /* it was not there */ } }
/** A pack counts as installed only when its marker is there. The marker is written last. */
export async function installed() { const out = []; for await (const n of (await root()).keys()) if (n.endsWith('.ok')) out.push(n.slice(0, -3)); return out.sort(); }
