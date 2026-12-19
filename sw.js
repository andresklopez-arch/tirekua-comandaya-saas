// La compilación sustituye la marca por la fecha de publicación (ver vite.config.ts).
const CACHE_NAME = 'tirekua-pwa-20261219181732';
const NAVIGATION_TIMEOUT_MS = 8000;
const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.json',
  './favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="es-MX">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tirekua · Sin Conexión</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background:#FAF9F6; color:#1E293B; margin:0; display:flex; align-items:center; justify-content:center; min-height:100dvh; padding:24px; text-align:center; }
      .card { background:#fff; border:1px solid #e2e8f0; border-radius:24px; padding:32px 24px; max-width:380px; box-shadow:0 10px 25px rgba(15,23,42,.08); }
      h1 { font-size:20px; margin:0 0 8px; }
      p { font-size:14px; color:#475569; margin:0 0 20px; line-height:1.5; }
      button { background:#F97316; color:#fff; border:none; border-radius:14px; padding:12px 20px; font-weight:700; font-size:14px; cursor:pointer; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Sin conexión a internet</h1>
      <p>Tirekua necesita conexión para cargar esta vista por primera vez. Verifica tu Wi-Fi o datos móviles e intenta nuevamente.</p>
      <button onclick="window.location.reload()">Reintentar conexión</button>
    </div>
  </body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function offlinePage() {
  return new Response(OFFLINE_FALLBACK_HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

/** Siempre la versión publicada; la copia guardada solo entra si no hay red. */
async function openPage(request) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), NAVIGATION_TIMEOUT_MS);
  try {
    const res = await fetch(request.url, { cache: 'no-cache', signal: abort.signal });
    if (res.status >= 500) throw new Error('Servidor no disponible');
    if (res.ok) {
      // Todas las rutas son la misma página: una sola copia, siempre la más reciente.
      const cache = await caches.open(CACHE_NAME);
      await cache.put('./index.html', res.clone());
    }
    return res;
  } catch {
    return (await caches.match('./index.html')) || offlinePage();
  } finally {
    clearTimeout(timer);
  }
}

async function saveAndReturn(request) {
  const res = await fetch(request);
  if (res.status === 200) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, res.clone());
  }
  return res;
}

/** Los archivos de /assets/ llevan su versión en el nombre: si están guardados, sirven. */
async function openAsset(request) {
  return (await caches.match(request)) || saveAndReturn(request);
}

/** Íconos y manifiesto: se responde con la copia y se actualiza para la siguiente vez. */
async function openStatic(event) {
  const cached = await caches.match(event.request);
  if (!cached) return saveAndReturn(event.request);
  event.waitUntil(saveAndReturn(event.request).catch(() => undefined));
  return cached;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;

  if (request.mode === 'navigate') {
    event.respondWith(openPage(request));
  } else if (url.pathname.includes('/assets/')) {
    event.respondWith(openAsset(request));
  } else if (/\.(png|svg|json)$/.test(url.pathname)) {
    event.respondWith(openStatic(event));
  }
});

// Avisos con la pantalla apagada (los envía la función web-push-notify)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Tirekua · Alerta en Vivo',
    body: 'Tienes una nueva orden o solicitud en tu negocio.',
    url: './',
    tag: 'tirekua-push',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    const text = event.data ? event.data.text() : '';
    if (text) payload.body = text;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: payload.tag,
      vibrate: [200, 90, 200],
      requireInteraction: true,
      data: { url: payload.url || './' },
    }),
  );
});

// Al tocar el aviso: si esa vista ya está abierta, se enfoca; si no, se abre aparte.
// Nunca se cambia de página una pestaña ocupada (podría estar cobrando una cuenta).
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scope = self.registration.scope;
  const requested = new URL((event.notification.data && event.notification.data.url) || './', scope);
  const target = requested.origin === self.location.origin ? requested.href : scope;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((client) => client.url === target);
      return open ? open.focus() : self.clients.openWindow(target);
    }),
  );
});
