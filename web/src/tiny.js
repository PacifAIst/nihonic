// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** A worker of its own, so that the page never stands still: TinyASR in WebAssembly (ears/src/web.rs) and its models. */
const AT = globalThis.TINY, NAME = `tiny-${AT.version}`;
let e;

/** A file from the device, or from the website the first time. Kept by itself, because a new version of the page should not cost 40 MB. */
async function file(name, came) {
  const c = await caches.open(NAME), kept = await c.match(name);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  const r = await fetch(name);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const all = [], reader = r.body.getReader();
  for (let x; !(x = await reader.read()).done;) { all.push(x.value); came(x.value.length); }
  const b = new Blob(all);
  await c.put(name, new Response(b));
  return new Uint8Array(await b.arrayBuffer());
}
const unzip = parts => new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
function give(b) {
  const u = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength), p = e.room(u.length);
  new Uint8Array(e.memory.buffer, p, u.length).set(u);
  return [p, u.length];
}
const text = () => new TextDecoder().decode(new Uint8Array(e.memory.buffer, e.text(), e.text_length()));

let loading;
const load = () => loading ??= (async () => {
  let have = 0;
  const parts = [], came = n => { have += n; postMessage({ part: Math.min(.99, have / AT.size) }); };
  for (const f of AT.files) parts.push(await file(f, came));
  const wasm = parts.shift(), vad = parts.shift();
  e = (await WebAssembly.instantiate(wasm)).instance.exports;
  const [ja, v] = [await unzip(parts), await unzip([vad])];
  parts.length = 0;
  if (!e.load(...give(ja), ...give(v))) throw new Error('The models are not right');
  // Older versions of the models.
  for (const n of await caches.keys()) if (n.startsWith('tiny-') && n !== NAME) await caches.delete(n);
})().catch(why => { loading = e = undefined; throw why; });

const DO = {
  load,
  async fresh() { await load(); e.fresh(); },
  async listen(pcm) { await load(); const is = e.listen(...give(pcm)); return is === 2 ? { hearing: false, text: text() } : { hearing: is === 1 }; },
  async hear(pcm) { await load(); e.hear(...give(pcm)); return text(); },
};
// One after the other, in the order in which they came.
let queue = Promise.resolve();
onmessage = ({ data: { id, what, pcm } }) => {
  queue = queue.then(() => DO[what](pcm)).then(ok => postMessage({ id, ok }), why => postMessage({ id, why: String(why) }));
};
