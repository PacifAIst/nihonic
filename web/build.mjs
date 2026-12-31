// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * Builds the website into web/dist, or with --app the page inside the Android app into android/out/www.
 * Fails if it gets too heavy for an old phone.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { fetchModels } from '../ears/fetch.mjs';
import { buildDict } from '../dict/build.mjs';

const app = process.argv.includes('--app'), pc = process.argv.includes('--pc');
/** The app as Google Play gets it: no donation link (Play's payment rules), and a button to report an answer (its AI rules). */
const play = process.argv.includes('--play');
const at = p => fileURLToPath(new URL(p, import.meta.url)), out = p => at((app ? '../android/out/www/' : pc ? '../pc/out/www/' : 'dist/') + p);
const SCRIPT = 34_000, PAGE = 40_000;
/** Browsers of about 2020. Android updates its browser even on old phones. */
const target = ['chrome80', 'firefox78', 'safari15'];
const common = { bundle: true, minify: true, format: 'esm', target, legalComments: 'none', define: { 'globalThis.APP': String(app), 'globalThis.PC': String(pc), 'globalThis.PLAY': String(play) } };

/** TinyASR on the website: in pieces, because Cloudflare takes no file above 25 MB. Compressed here, once and well. */
const tiny = { version: '', files: [], size: 0 }, pieces = new Map();
if (!app && !pc) {
  const from = at('../ears/out/models/');
  await fetchModels(from);
  const ja = gzipSync(await readFile(from + 'ja.tzf'), { level: 9 }), half = Math.ceil(ja.length / 2);
  const all = [await readFile(at('../ears/ears.wasm')), gzipSync(await readFile(from + 'vad.onnx'), { level: 9 }), ja.subarray(0, half), ja.subarray(half)];
  const hash = createHash('sha256');
  for (const b of all) hash.update(b);
  tiny.version = hash.digest('hex').slice(0, 10);
  all.forEach((b, i) => { const name = `/tiny/${tiny.version}-${i}`; pieces.set(name, b); tiny.files.push(name); tiny.size += b.length; });
}
common.define['globalThis.TINY'] = JSON.stringify(tiny);

await rm(out(''), { recursive: true, force: true });
await mkdir(out('dict'), { recursive: true });
await cp(at('static'), out(''), { recursive: true });
await cp(at('lang'), out('lang'), { recursive: true });
// The encoder for MP3 is only loaded when somebody wants a file.
await build({ ...common, entryPoints: [at('src/app.ts'), at('static/app.css')], outdir: out(''), entryNames: '[name]', chunkNames: '[name]-[hash]', splitting: true, allowOverwrite: true });
await cp(at('../node_modules/wasm-media-encoders/wasm/mp3.wasm'), out('mp3.wasm'));
const { meta } = await buildDict(out('dict'));

const files = (await readdir(out(''), { withFileTypes: true })).filter(f => f.isFile() && !f.name.startsWith('_')).map(f => f.name).sort();
const bytes = new Map(await Promise.all(files.map(async f => [f, await readFile(out(f))])));
const gz = f => gzipSync(bytes.get(f)).length;

if (!app) await build({ ...common, entryPoints: [at('src/ears.js')], outfile: out('ears.js') });
if (pieces.size) {
  await build({ ...common, entryPoints: [at('src/tiny.js')], outfile: out('tiny.js') });
  await mkdir(out('tiny'));
  for (const [name, b] of pieces) await writeFile(out(name.slice(1)), b);
}
if (app || pc) {
  // The app needs none of this.
  for (const f of ['_headers', 'manifest.webmanifest', 'privacy.html', 'icon-512.png', 'square-512.png', 'icon-192.png']) await rm(out(f), { force: true });
} else {
  await build({ ...common, entryPoints: [at('src/server.ts')], outfile: out('_worker.js'), target: 'es2022' });
  await writeFile(out('_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }));
  const hash = createHash('sha256');
  for (const f of ['ears.js', 'tiny.js']) { files.push(f); bytes.set(f, await readFile(out(f))); }
  for (const [name, b] of bytes) hash.update(name).update(b);
  for (const f of (await readdir(at('lang'))).sort()) hash.update(await readFile(at(`lang/${f}`)));
  const version = hash.digest('hex').slice(0, 12);
  // A new address with every version, or browsers and Cloudflare go on with the old files.
  for (const f of ['index.html', 'privacy.html']) await writeFile(out(f), (await readFile(out(f), 'utf8')).replace(/(["/])(app\.(?:js|css))"/g, `$1$2?${version}"`));
  const shell = files.filter(f => !/512|mp3/.test(f)).map(f => f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, ''));
  const worker = (await readFile(at('src/sw.js'), 'utf8')).replace("'VERSION'", JSON.stringify(version)).replace("['FILES']", JSON.stringify(shell)).replace("'DICT'", JSON.stringify(meta.date));
  await writeFile(out('sw.js'), worker);
}
const first = ['index.html', 'app.css', 'app.js', 'icon.svg'].reduce((n, f) => n + gz(f), 0);
console.log(`script ${gz('app.js')} bytes, first visit ${first} bytes (gzip), script with brotli ${brotliCompressSync(bytes.get('app.js')).length}, ${meta.entries} words`);
if (gz('app.js') > SCRIPT || first > PAGE) throw new Error('Nihonic has become too heavy.');
