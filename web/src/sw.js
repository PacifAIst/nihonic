// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/* Keeps the page, its languages and what was looked up in the dictionary on the device, so that they work without a network.
   Never what people write. */
const NAME = 'nihonic-' + 'VERSION', DICT = 'dict-' + 'DICT', FILES = ['FILES'];
addEventListener('install', e => { skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(n => n !== NAME && n !== DICT && !n.startsWith('tiny-')).map(n => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', e => {
  const u = new URL(e.request.url), dict = u.pathname.startsWith('/dict/');
  if (e.request.method !== 'GET' || u.origin !== location.origin || !dict && !u.pathname.startsWith('/lang/') && !FILES.includes(u.pathname)) return;
  e.respondWith(caches.open(dict ? DICT : NAME).then(async c => {
    const kept = () => c.match(u.pathname);
    // Words of the dictionary never change under the same date. All the rest comes fresh, so that nobody is stuck with an old
    // version; without a network, or with a very slow one, the kept copy does.
    if (dict) { const hit = await kept(); if (hit) return hit; }
    const net = fetch(e.request).then(async res => { if (res.ok) await c.put(u.pathname, res.clone()); return res; });
    if (dict) return net;
    const slow = new Promise(r => setTimeout(r, 3000)).then(kept);
    return await Promise.race([net.catch(kept), slow.then(hit => hit ?? net)]) ?? net;
  }));
});
