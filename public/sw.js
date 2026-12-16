/* MOVA Flow — service worker simples e seguro.
   Funciona na raiz e em subcaminho (GitHub Pages /mova-flow/): tudo é
   resolvido a partir do escopo do próprio service worker.
   Navegação: rede primeiro, cache só como reserva offline (ninguém fica
   preso em versão velha). Estáticos do próprio site: cache com revalidação.
   Só GET, só mesma origem. Dados do usuário ficam no localStorage, fora do cache. */
const CACHE = 'mova-flow-v0.19.0-dev'
const SCOPE = self.registration.scope
const PRECACHE = ['', 'index.html', 'manifest.webmanifest', 'mova-flow-logo.svg', 'mova-flow-icon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']
  .map((path) => new URL(path, SCOPE).toString())
const INDEX = new URL('index.html', SCOPE).toString()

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
          caches.open(CACHE).then((cache) => cache.put(INDEX, copy))
          return response
        })
        .catch(() => caches.match(INDEX)),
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
