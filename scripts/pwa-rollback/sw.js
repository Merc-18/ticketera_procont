/* Service Worker de RETIRO de Ticketera Procont (rollback PWA-01, 01/12/2026). Sin dependencias ni marcadores.
 * Se publica en /sw.js solo para retirar la PWA:
 *  - build con TICKETERA_PWA_ROLLBACK=1 (vite.config.ts lo escribe en dist/sw.js y la app deja de registrar el SW), o
 *  - copiado a public/sw.js en un revert a una versión anterior a la PWA (sin él, el SW instalado seguiría activo).
 * El navegador lo detecta como actualización (contenido distinto), lo activa sin esperar, borra las cachés
 * «ticketera-*» y se da de baja. NO recarga ni navega pestañas: las abiertas siguen funcionando y su próxima carga va
 * directa a la red. Sin manejador fetch: nada se sirve desde caché. */
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Toma el control de las pestañas (sustituye al SW anterior, que dejaría de interceptar) y después se da de baja.
    await self.clients.claim()
    const sweep = async () => { for (const key of await caches.keys()) if (key.startsWith('ticketera-')) await caches.delete(key) }
    await sweep()
    await self.registration.unregister()
    // Segunda pasada: peticiones que el SW anterior tenía en vuelo al tomar el control.
    await new Promise(resolve => setTimeout(resolve, 3000)); await sweep()
  })())
})
self.addEventListener('message', event => {
  if (event.data?.type === 'GET_VERSION' && event.ports[0]) event.ports[0].postMessage('retired')
})
