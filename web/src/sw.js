// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/* Keeps the page, its languages and what was looked up in the dictionary on the device, so that they work without a network.
   Never what people write. */
const NAME = 'nihonic-' + 'VERSION', DICT = 'dict-' + 'DICT', FILES = ['FILES'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(n => n !== NAME && n !== DICT).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), dict = u.pathname.startsWith('/dict/');
  if (e.request.method !== 'GET' || u.origin !== location.origin || !dict && !u.pathname.startsWith('/lang/') && !FILES.includes(u.pathname)) return;
  e.respondWith(caches.open(dict ? DICT : NAME).then(async c => {
    const hit = await c.match(u.pathname);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) await c.put(u.pathname, res.clone());
    return res;
  }));
});
