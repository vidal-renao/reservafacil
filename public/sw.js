// Service worker de ReservaFácil (REQ-023). Hace una sola cosa: si una NAVEGACIÓN falla porque no hay conexión, muestra la
// página «sin conexión» (que dice con claridad que no se pueden hacer reservas). No guarda ninguna otra página, imagen ni
// respuesta: ni reservas, ni cuentas, ni enlaces personales, ni datos de nadie. Las peticiones que no son navegaciones pasan
// tal cual al navegador.
const CACHE = 'reservafacil-offline-v1';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('reservafacil-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.mode !== 'navigate') return;
  event.respondWith(
    fetch(request).catch(async () => {
      const offline = await caches.match(OFFLINE_URL, { cacheName: CACHE });
      return offline ?? Response.error();
    }),
  );
});
