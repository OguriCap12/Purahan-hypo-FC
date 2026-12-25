// Second visits start at once, and the game opens without a connection. Files with a version (?v=...) never change, so they are kept;
// the page itself always comes fresh while there is a connection, and nothing from /api/ is ever kept.
const BOX = 'hypo-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
async function store(r, res) {
  const c = await caches.open(BOX), u = new URL(r.url);
  if (u.searchParams.has('v')) for (const k of await c.keys()) { const q = new URL(k.url); if (q.origin + q.pathname === u.origin + u.pathname && q.search !== u.search) await c.delete(k); } // the version before
  await c.put(r, res);
}
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url), own = u.origin === location.origin;
  if (r.method !== 'GET' || own && u.pathname.startsWith('/api/')) return;
  const fixed = own ? u.searchParams.has('v') || u.pathname.endsWith('.woff2') : /^https:\/\/cdn\.jsdelivr\.net\/npm\/[^/]+@\d/.test(r.url);
  if (!own && !fixed) return;
  const load = () => fetch(r).then(x => { if (x.status === 200) e.waitUntil(store(r, x.clone()).catch(() => 0)); return x; });
  e.respondWith(fixed ? caches.match(r).then(h => h || load()) : load().catch(async x => { const h = await caches.match(r) || r.mode === 'navigate' && await caches.match('/'); if (h) return h; throw x; }));
});
