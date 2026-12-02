/* Service Worker de Ticketera Procont (PWA-01, 01/12/2026). Sin dependencias.
 * Seguridad: solo guarda recursos ESTÁTICOS PÚBLICOS del propio origen (lista permitida). Nunca intercepta otros
 * orígenes (Supabase: datos, Auth, Storage, Realtime), métodos distintos de GET ni rutas con información de usuario.
 * El HTML se guarda una sola vez como «shell» público ('/'), sin claves por URL (los enlaces con token no se almacenan).
 * Actualización: la versión nueva queda en espera hasta que la persona pulse «Actualizar» (mensaje SKIP_WAITING).
 * Retiro de emergencia: scripts/pwa-rollback/sw.js (ver docs/validation/pwa-01-20261201/ROLLBACK.md). */
const VERSION = '__SW_VERSION__' // lo sustituye el build (vite.config.ts) por la versión AAAAMMDDHHmm
const PREFIX = 'ticketera-static-'
const CACHE = PREFIX + VERSION
const SHELL = '/'
// El build sustituye la lista vacía por TODOS los archivos generados en /assets (JS, CSS, fuentes, imágenes), incluidos
// los fragmentos diferidos: así la app arranca y navega sin red desde la primera instalación, no solo tras visitarlos.
const BUILD_ASSETS = /*__SW_ASSETS__*/[]
const PRECACHE = [SHELL, '/manifest.webmanifest', '/brand/procont-logo.png', '/fonts/host-grotesk.woff2',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png', ...BUILD_ASSETS]
const STATIC_PATH = /^\/(?:assets\/[\w./-]+\.(?:js|css|woff2?|png|svg|webp|jpg)|fonts\/[\w.-]+\.woff2|brand\/[\w.-]+\.png|icons\/[\w.-]+\.png|manifest\.webmanifest)$/

/** Decide si una petición puede leerse/guardarse en Cache Storage. Exportada para pruebas (sin efectos). */
function cacheable(request, origin) {
  if (request.method !== 'GET') return false
  const url = new URL(request.url)
  if (url.origin !== origin || url.search) return false
  return STATIC_PATH.test(url.pathname)
}
self.__ticketeraCacheable = cacheable

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(PRECACHE.map(path => new Request(path, { cache: 'reload' })))))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Se conserva la caché de la versión anterior (la última creada antes de esta): las pestañas que siguen abiertas con
    // el código anterior pueden cargar sus fragmentos diferidos aunque el servidor ya publique otra versión. Las más
    // antiguas se eliminan. Solo hay estáticos públicos, así que conservarla no expone datos.
    const others = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE)
    const previous = others[others.length - 1]
    for (const key of others) if (key !== previous) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (!event.data) return
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data.type === 'GET_VERSION' && event.ports[0]) event.ports[0].postMessage(VERSION)
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    // Red primero; sin conexión, el shell público. La respuesta de red no se guarda (puede llevar tokens en la URL).
    event.respondWith(fetch(request).catch(async () => (await caches.match(SHELL, { cacheName: CACHE })) || Response.error()))
    return
  }
  if (!cacheable(request, self.location.origin)) return
  event.respondWith((async () => {
    // Busca en la caché actual y en la anterior (archivos con hash: el mismo nombre siempre es el mismo contenido).
    const hit = (await caches.match(request, { cacheName: CACHE })) || (await caches.match(request))
    if (hit) return hit
    const response = await fetch(request)
    if (response.ok && response.type === 'basic') await (await caches.open(CACHE)).put(request, response.clone())
    return response
  })())
})
