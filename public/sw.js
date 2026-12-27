const version = 'krikbuzz-4'
const files = [
  '/',
  '/app.js',
  '/view.js',
  '/style.css',
  '/icon.svg',
  '/stadium.webp',
  '/manifest.webmanifest',
  '/fonts/inter.woff2',
  '/fonts/score.woff2',
]
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('krikbuzz-') && k !== version)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (
    e.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !files.includes(url.pathname)
  )
    return
  e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)))
})
