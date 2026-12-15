/* MOVA Flow — service worker simples e seguro (0.12.0).
   Estratégia para não prender ninguém em versão velha:
   - Navegação (HTML): rede primeiro; cache só como reserva offline.
   - Arquivos estáticos do próprio site (JS/CSS com hash, logo, manifest):
     cache com revalidação em segundo plano.
   - Só GET, só mesma origem. Nada de dados do usuário passa por aqui:
     fluxos, execuções e eventos ficam no localStorage, fora do cache. */
const CACHE = 'mova-flow-v0.12.0'
const PRECACHE = ['/', '/index.html', '/manifest.webmanifest', '/mova-flow-logo.svg', '/mova-flow-icon.svg']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put('/index.html', copy))
          return response
        })
        .catch(() => caches.match('/index.html')),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone()
            caches.open(CACHE).then((cache) => cache.put(request, copy))
          }
          return response
        })
        .catch(() => cached)
      return cached || network
    }),
  )
})
