// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The two models for speech, unpacked and checked: node ears/fetch.mjs FOLDER. 40 MB, once. */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const FROM = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/';
export const MODELS = {
  'ja.tzf': ['ja.tzf.gz', 'a26b9d0a81371d26fd8bb53feff6488051496d9843da86a74f5838dc560b6da8'],
  'vad.onnx': ['silero_vad.onnx.gz', 'f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31'],
};
const sum = b => createHash('sha256').update(b).digest('hex');

export async function fetchModels(folder) {
  await mkdir(folder, { recursive: true });
  for (const [name, [there, want]] of Object.entries(MODELS)) {
    const to = join(folder, name);
    if (sum(await readFile(to).catch(() => '')) === want) continue;
    let b, why;
    for (let i = 0; i < 3 && !b; i++) {
      try {
        const r = await fetch(FROM + there);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const x = gunzipSync(Buffer.from(await r.arrayBuffer()));
        if (sum(x) !== want) throw new Error('wrong checksum');
        b = x;
      } catch (e) { why = e; }
    }
    if (!b) throw new Error(`${there}: ${why}`);
    await writeFile(`${to}.part`, b);
    await rename(`${to}.part`, to);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await fetchModels(process.argv[2] ?? fileURLToPath(new URL('out/models', import.meta.url)));
