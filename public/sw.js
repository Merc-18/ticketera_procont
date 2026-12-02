/* Service Worker de Ticketera Procont (PWA-01, 01/12/2026). Sin dependencias.
 * Seguridad: solo guarda recursos ESTÁTICOS PÚBLICOS del propio origen (lista permitida). Nunca intercepta otros
 * orígenes (Supabase: datos, Auth, Storage, Realtime), métodos distintos de GET ni rutas con información de usuario.
 * El HTML se guarda una sola vez como «shell» público ('/'), sin claves por URL (los enlaces con token no se almacenan).
 * Actualización: la versión nueva queda en espera hasta que la persona pulse «Actualizar» (mensaje SKIP_WAITING).
 * Retiro de emergencia: scripts/pwa-rollback/sw.js (ver docs/validation/pwa-01-20261201/ROLLBACK.md). */
const VERSION = '__SW_VERSION__' // lo sustituye el build (vite.config.ts) por la versión visible AAAAMMDDHHmm
// Identidad por contenido (hash de la lista de /assets y del HTML): dos builds del mismo minuto no comparten caché.
const BUILD_ID = '__SW_ID__'
const PREFIX = 'ticketera-static-'
const CACHE = PREFIX + VERSION + '-' + BUILD_ID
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
    // Se conservan las cachés que aún usa alguna pestaña abierta (con código anterior, para que pueda cargar sus
    // fragmentos diferidos aunque el servidor ya publique otra versión). Si alguna pestaña no responde (p. ej. congelada
    // en segundo plano en el móvil), no se borra ninguna: se limpiarán en una activación en la que respondan todas.
    // Solo hay estáticos públicos: conservarlas no expone datos.
    const others = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE)
    const { entries, silent } = await openEntries()
    const keep = new Set(silent ? others : [])
    for (const key of others) {
      const cache = await caches.open(key)
      for (const entry of entries) if (await cache.match(entry)) keep.add(key)
    }
    for (const key of others) if (!keep.has(key)) await caches.delete(key)
    await self.clients.claim()
  })())
})

/** Pregunta a cada pestaña abierta qué script de entrada ejecuta (máx. 1 s). silent = alguna no respondió. */
async function openEntries() {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const answers = await Promise.all(windows.map(client => new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(null), 1000)
    channel.port1.onmessage = event => { clearTimeout(timer); resolve(typeof event.data === 'string' ? event.data : null) }
    try { client.postMessage({ type: 'GET_ENTRY' }, [channel.port2]) } catch { clearTimeout(timer); resolve(null) }
  })))
  return { entries: answers.filter(Boolean), silent: answers.some(answer => answer === null) }
}

self.addEventListener('message', event => {
  if (!event.data) return
  if (event.data.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data.type === 'GET_VERSION' && event.ports[0]) event.ports[0].postMessage(VERSION)
  // ¿Esta versión contiene exactamente el código de la página que pregunta? (script de entrada con hash de contenido)
  if (event.data.type === 'HAS_ENTRY' && event.ports[0]) event.ports[0].postMessage(BUILD_ASSETS.includes(event.data.entry))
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
    // Solo si la caché sigue existiendo: si un retiro (rollback) la borró mientras esta petición estaba en vuelo, no se
    // vuelve a crear.
    if (response.ok && response.type === 'basic' && await caches.has(CACHE)) await (await caches.open(CACHE)).put(request, response.clone())
    return response
  })())
})
