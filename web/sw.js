// Service worker: recibe los avisos con la app cerrada y guarda la interfaz para abrir sin conexión.
const CACHE = 'radar-6';
const SHELL = ['./', 'app.css', 'js/app.js', 'js/core.js', 'js/views.js', 'js/push.js', 'js/static.js',
  'js/static-settings.js', 'fonts/geist.woff2', 'fonts/barlow-condensed-600.woff2', 'icons/icon.svg'];
const STATIC = new URL(location.href).searchParams.has('static'); // GitHub Pages: no hay API
const asset = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !['radar-abiertos', 'radar-avisos'].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Red primero: la copia guardada solo se usa sin conexión. Los datos de /api nunca se guardan.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || (!STATIC && url.pathname.startsWith('/api/'))) return;
  const asked = e.request.mode === 'navigate' ? e.request : new Request(e.request, { cache: 'no-cache' }); // sin mezclar versiones
  e.respondWith(fetch(asked).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return res;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});

// --- Avisos sin servidor (GitHub Pages) ---
// Compara data.json con lo ya avisado. Se llama desde la página abierta y, si está instalada, por periodicsync.
const NOTICES = () => caches.open('radar-avisos');
const MARK = () => asset('avisos-estado');
async function readMark() { const r = await (await NOTICES()).match(MARK()); return r ? r.json() : null; }
async function writeMark(mark) { await (await NOTICES()).put(MARK(), new Response(JSON.stringify(mark))); }

let checking = Promise.resolve();
const checkNews = () => (checking = checking.then(async () => {
  const mark = await readMark();
  if (!mark || Notification.permission !== 'granted') return;
  const data = await (await fetch(asset('data.json'), { cache: 'no-store' })).json();
  const fresh = data.sources.flatMap((s) => s.items.filter((i) => !i.history && i.detected_at > mark.since && !mark.done.includes(`${s.platform}:${i.external_id}`))
    .map((i) => ({ s, i, key: `${s.platform}:${i.external_id}` })));
  await writeMark({ since: data.generated_at > mark.since ? data.generated_at : mark.since, done: mark.done.slice(-200) });
  if (fresh.length > 4) {
    await self.registration.showNotification(`${fresh.length} novedades en RADAR`, { body: [...new Set(fresh.map(({ s }) => s.name))].join(', '), tag: 'resumen', icon: asset('icons/icon-192.png'), badge: asset('icons/badge-96.png'), data: { url: asset('#/notificaciones') } });
    return;
  }
  for (const { s, i, key } of fresh) {
    await self.registration.showNotification(i.reminder ? i.title : `Nueva publicación de ${s.name}`, {
      body: i.reminder ? 'Ábrelo para ver si hay algo nuevo.' : i.title, tag: key, icon: s.avatar || asset('icons/icon-192.png'), badge: asset('icons/badge-96.png'),
      ...(i.thumbnail ? { image: i.thumbnail } : {}), data: { url: i.url, id: key },
    });
  }
}).catch(() => {}));

self.addEventListener('message', (e) => {
  const reply = (v) => e.ports[0]?.postMessage(v);
  const jobs = {
    'avisos-on': () => writeMark({ since: new Date().toISOString(), done: [] }).then(() => reply(true)),
    'avisos-off': async () => { await (await NOTICES()).delete(MARK()); reply(false); },
    'avisos-estado': async () => reply(Boolean(await readMark())),
    'avisos-ver': async () => { await checkNews(); reply(true); },
  };
  if (jobs[e.data?.type]) e.waitUntil(jobs[e.data.type]());
});
self.addEventListener('periodicsync', (e) => { if (e.tag === 'radar') e.waitUntil(checkNews()); });

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data.json(); } catch { /* aviso sin contenido legible */ }
  const options = {
    body: data.body || '',
    tag: data.tag, // el mismo aviso nunca aparece dos veces en el dispositivo
    icon: data.icon || asset('icons/icon-192.png'),
    badge: asset('icons/badge-96.png'),
    data: { url: data.url || './', id: data.id },
  };
  if (data.image) options.image = data.image;
  if (data.id) options.actions = [{ action: 'open', title: 'Ver publicación' }, ...(STATIC ? [] : [{ action: 'save', title: 'Guardar' }])];
  e.waitUntil(Promise.all([
    self.registration.showNotification(data.title || 'RADAR', options),
    STATIC && data.id && readMark().then((m) => m && writeMark({ ...m, done: [...m.done, String(data.id)] })),
    self.clients.matchAll({ type: 'window' }).then((all) => all.forEach((c) => c.postMessage('refresh'))),
  ]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, id } = e.notification.data;
  // En GitHub Pages se anota en la caché y la página lo recoge al abrirse.
  const patch = (body) => id && (STATIC ? caches.open('radar-abiertos')
    .then((c) => c.put(asset(`abierto?id=${encodeURIComponent(id)}`), new Response(''))) : fetch(`/api/publications/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Radar': '1' }, body: JSON.stringify(body),
  })).catch(() => {});
  if (e.action === 'save') e.waitUntil(Promise.resolve(patch({ saved: true })));
  else e.waitUntil(Promise.all([self.clients.openWindow(url), patch({ seen: true })]));
});
