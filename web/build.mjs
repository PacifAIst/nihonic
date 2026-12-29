// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Builds the website into web/dist. Fails if it gets too heavy for an old phone. */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const at = p => fileURLToPath(new URL(p, import.meta.url));
const SCRIPT = 20_000, PAGE = 40_000;
/** Browsers of about 2020. Android updates its browser even on old phones. */
const target = ['chrome80', 'firefox78', 'safari15'];

await rm(at('dist'), { recursive: true, force: true });
await mkdir(at('dist'));
await cp(at('static'), at('dist'), { recursive: true });
await build({ entryPoints: [at('src/app.ts'), at('static/app.css')], outdir: at('dist'), entryNames: '[name]', bundle: true, minify: true, format: 'esm', target, allowOverwrite: true, legalComments: 'none' });

const files = (await readdir(at('dist'))).filter(f => !f.startsWith('_')).sort();
const bytes = new Map(await Promise.all(files.map(async f => [f, await readFile(at(`dist/${f}`))])));
const hash = createHash('sha256');
for (const [name, b] of bytes) hash.update(name).update(b);
const shell = files.filter(f => !/512/.test(f)).map(f => f === 'index.html' ? '/' : '/' + f.replace(/\.html$/, ''));
const worker = (await readFile(at('src/sw.js'), 'utf8')).replace("'VERSION'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace("['FILES']", JSON.stringify(shell));
await writeFile(at('dist/sw.js'), worker);

const gz = f => gzipSync(bytes.get(f)).length;
const first = ['index.html', 'app.css', 'app.js', 'icon.svg'].reduce((n, f) => n + gz(f), 0);
console.log(`script ${gz('app.js')} bytes, first visit ${first} bytes (gzip), script with brotli ${brotliCompressSync(bytes.get('app.js')).length}`);
if (gz('app.js') > SCRIPT || first > PAGE) throw new Error('The website has become too heavy.');
