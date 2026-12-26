// Pozwala otworzyć aplikację bez internetu (dane z Dysku wymagają połączenia).
const C = 'bd-v11', FILES = ['./', 'index.html', '../core.js', '../home.js', '../home-ui.js', '../szkielet.js', '../ekrany.js', '../aplikacja.js', '../styl.css', '../pismo/archivo.woff2', '../pismo/archivo-ext.woff2', 'manifest.webmanifest', '../icon.svg', '../icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
// po aktualizacji usuwam poprzednie wersje tej aplikacji (nie ruszam plików z „Udostępnij” ani drugiej aplikacji)
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^bd-v\d+$/.test(k) && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  // „Udostępnij” z aplikacji banku: plik trafia do schowka, aplikacja zaimportuje go po odblokowaniu
  if (e.request.method === 'POST' && u.origin === location.origin && u.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData(), c = await caches.open('bd-df-share');
        let i = 0; for (const f of fd.getAll('csv')) if (f && f.name) await c.put('./shared/' + Date.now() + '-' + (i++) + '?name=' + encodeURIComponent(f.name), new Response(f));
      } catch (err) {}
      return Response.redirect('./?share=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Google API zawsze przez sieć
  // no-cache: zawsze pytam serwer o nowszą wersję, żeby po aktualizacji nie mieszały się stare i nowe pliki
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(C).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.open(C).then(x => x.match(e.request)).then(r => r || Response.error())));
});
