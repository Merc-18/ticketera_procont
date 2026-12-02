// PWA-01 (01/12/2026): registro del Service Worker, actualización segura, instalación y estado de conexión.
// Sin dependencias. Solo se registra en builds de producción: el desarrollo y las pruebas con Vite no usan SW.
import { useSyncExternalStore } from 'react'
import { PENDING_CARD_OPERATION } from './card-operations-client'

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
export type PwaState = {
  online: boolean
  /** Hubo una desconexión en esta sesión y se acaba de recuperar (aviso breve). */
  reconnected: boolean
  updateReady: boolean
  /** Otra pestaña activó una versión nueva: esta sigue con su código y se avisa para recargar cuando convenga. */
  updatedElsewhere: boolean
  canInstall: boolean
  /** iOS/iPadOS sin evento de instalación: se ofrecen instrucciones de «Añadir a pantalla de inicio». */
  iosInstallHint: boolean
  standalone: boolean
}

const listeners = new Set<() => void>()
const nav = typeof navigator !== 'undefined' ? navigator : undefined
const isStandalone = () => typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (nav as Navigator & { standalone?: boolean })?.standalone === true)
const isIOS = () => !!nav && (/iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1))

let state: PwaState = { online: nav?.onLine ?? true, reconnected: false, updateReady: false, updatedElsewhere: false, canInstall: false,
  iosInstallHint: false, standalone: false }
let deferredPrompt: InstallPrompt | null = null
let registration: ServiceWorkerRegistration | null = null
let reconnectTimer: number | undefined
const set = (patch: Partial<PwaState>) => { state = { ...state, ...patch }; listeners.forEach(l => l()) }

/** Hay una operación de tarjetas pendiente de confirmar: recargar ahora podría interrumpirla. */
export const operationInProgress = () => { try { return !!sessionStorage.getItem(PENDING_CARD_OPERATION) } catch { return false } }

// Escrituras en curso (guardados, RPC, subidas de adjuntos a Storage): todas usan fetch con un método distinto de GET.
let writesInFlight = 0
function trackWrites() {
  const original = window.fetch
  if (typeof original !== 'function') return
  window.fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
    if (method === 'GET' || method === 'HEAD') return original.call(window, input, init)
    writesInFlight++
    // fetch se resuelve con las cabeceras: la escritura sigue «en curso» hasta recibir el cuerpo completo y 250 ms más,
    // para que el código que procesa la respuesta (p. ej. guardar el plan de una operación de tarjetas) termine antes.
    let done = false
    const finish = () => { if (!done) { done = true; window.setTimeout(() => { writesInFlight-- }, 250) } }
    return original.call(window, input, init).then(response => {
      response.clone().arrayBuffer().then(finish, finish)
      return response
    }, error => { finish(); throw error })
  } as typeof window.fetch
}

// Formularios con cambios sin guardar: campos editados dentro de un formulario, un diálogo o un editor en línea marcado
// con data-unsaved-edit (p. ej. filas de catálogos y áreas) que siguen en pantalla.
// Solo deja de contar al cerrarlo (el campo sale del DOM) o restablecerlo: enviar no basta, porque el envío puede fallar
// (validación o error del servidor) y el borrador seguiría en pantalla. Búsquedas y filtros no cuentan.
const edited = new Set<Element>()
function trackEdits() {
  const mark = (event: Event) => {
    const el = event.target
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return
    if (el instanceof HTMLInputElement && ['search', 'hidden'].includes(el.type)) return
    if (!el.closest('form, [role="dialog"], dialog, [data-unsaved-edit]') || el.closest('[role="search"]')) return
    edited.add(el)
  }
  document.addEventListener('input', mark, true)
  document.addEventListener('change', mark, true)
  document.addEventListener('reset', event => {
    for (const el of [...edited]) if (event.target instanceof Node && event.target.contains(el)) edited.delete(el)
  }, true)
}
const unsavedEdits = () => { for (const el of [...edited]) if (!el.isConnected) edited.delete(el); return edited.size > 0 }

export type BusyReason = 'operation' | 'saving' | 'editing'
/** Motivo por el que recargar ahora interrumpiría algo en ESTA pestaña (o null si se puede recargar). */
export function busyReason(): BusyReason | null {
  if (operationInProgress()) return 'operation'
  if (writesInFlight > 0) return 'saving'
  if (unsavedEdits()) return 'editing'
  return null
}

export function initPwa() {
  if (typeof window === 'undefined') return
  trackWrites(); trackEdits()
  const standalone = isStandalone()
  set({ standalone, iosInstallHint: !standalone && isIOS() })
  window.addEventListener('online', () => {
    window.clearTimeout(reconnectTimer)
    set({ online: true, reconnected: true })
    reconnectTimer = window.setTimeout(() => set({ reconnected: false }), 4000)
  })
  window.addEventListener('offline', () => { window.clearTimeout(reconnectTimer); set({ online: false, reconnected: false }) })
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredPrompt = event as InstallPrompt; set({ canInstall: !isStandalone() }) })
  window.addEventListener('appinstalled', () => { deferredPrompt = null; set({ canInstall: false, iosInstallHint: false }) })
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', e => set({ standalone: e.matches, canInstall: !e.matches && !!deferredPrompt }))
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  if (__PWA_ENABLED__) void registerServiceWorker()
  else void retirePwa()
}

/** Build de rollback: retira el SW de Ticketera y sus cachés, sin recargar la página. Se pide al navegador el /sw.js
 * publicado (el SW de retiro), que toma el control, borra las cachés y se da de baja. Nunca se hace un unregister()
 * directo con el SW anterior activo: lo dejaría interceptando esta página. Si /sw.js no se puede descargar (sin red o
 * error) o sigue sirviendo el SW anterior (p. ej. caché HTTP intermedia), el retiro queda pendiente y se reintenta al
 * recuperar la conexión, al volver a la pestaña y cada minuto. Las cachés solo se borran con el retiro completado. */
let retiring = false
async function retirePwa() {
  if (retiring) return
  retiring = true
  let pending = false
  try {
    for (const reg of await navigator.serviceWorker.getRegistrations()) {
      if (!/\/sw\.js$/.test(reg.active?.scriptURL ?? reg.installing?.scriptURL ?? reg.waiting?.scriptURL ?? '')) continue
      try { await reg.update() } catch { pending = true; continue }
      // update() puede resolverse sin cambios o antes de instalar: se espera (máx. 10 s) a que el SW de retiro se dé de
      // baja él mismo, o a que sea el activo. unregister() de respaldo SOLO si el activo es el de retiro (no sirve nada);
      // si sigue activo el SW anterior, el retiro queda pendiente y se reintenta.
      let done = false
      for (let i = 0; i < 20 && !done; i++) {
        await new Promise(resolve => window.setTimeout(resolve, 500))
        if (!(await navigator.serviceWorker.getRegistrations()).includes(reg)) done = true
        else if (reg.active && await workerVersion(reg.active) === 'retired') { await reg.unregister().catch(() => false); done = true }
      }
      if (!done) pending = true
    }
    if (!pending) {
      const sweep = async () => { for (const key of await caches.keys()) if (key.startsWith('ticketera-')) await caches.delete(key) }
      await sweep()
      window.setTimeout(() => { void sweep().catch(() => undefined) }, 5000) // segunda pasada (peticiones en vuelo)
    }
  } catch { /* sin permisos de almacenamiento: nada que retirar */ }
  retiring = false
  if (pending && !retryArmed) {
    retryArmed = true
    const retry = () => { void retirePwa() }
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') retry() })
    window.setInterval(retry, 60 * 1000)
  }
}
let retryArmed = false

/** Script de entrada de esta página (nombre con hash de contenido): identifica exactamente el código que ejecuta. */
const entryScript = () => {
  const src = document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src')
  return src ? new URL(src, window.location.href).pathname : null
}

/** Versión que declara un SW ('retired' = SW de retiro); null si no responde en 1 s. */
const workerVersion = (worker: ServiceWorker) => new Promise<string | null>(resolve => {
  const channel = new MessageChannel()
  const timer = window.setTimeout(() => resolve(null), 1000)
  channel.port1.onmessage = e => { window.clearTimeout(timer); resolve(typeof e.data === 'string' ? e.data : null) }
  try { worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]) } catch { window.clearTimeout(timer); resolve(null) }
})

/** ¿La versión en espera contiene exactamente el código de esta página? */
const workerHasEntry = (worker: ServiceWorker) => new Promise<boolean>(resolve => {
  const entry = entryScript()
  if (!entry) { resolve(false); return }
  const channel = new MessageChannel()
  const timer = window.setTimeout(() => resolve(false), 3000)
  channel.port1.onmessage = e => { window.clearTimeout(timer); resolve(e.data === true) }
  worker.postMessage({ type: 'HAS_ENTRY', entry }, [channel.port2])
})

/** Hay una versión en espera: si esta página ya ejecuta ese código (carga nueva), se activa en silencio; si la página
 * sigue con código anterior (pestaña abierta durante un despliegue), se avisa y la persona decide cuándo recargar. */
async function onWaiting(worker: ServiceWorker | null) {
  if (!worker || !navigator.serviceWorker.controller) return
  if (await workerHasEntry(worker)) { expected = 'silent'; worker.postMessage({ type: 'SKIP_WAITING' }); return }
  set({ updateReady: true })
}

// Cambio de controlador: solo recarga la pestaña que pulsó «Actualizar». La activación silenciosa de una carga nueva no
// recarga nada. Las demás pestañas NO se recargan: conservan formularios, cargas y operaciones en curso, siguen
// cargando su código desde la caché anterior (que el SW conserva) y muestran un aviso para recargar cuando convenga.
let expected: 'none' | 'silent' | 'reload' = 'none'
function watchController() {
  let controlled = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    const was = controlled, mode = expected
    controlled = true; expected = 'none'
    if (mode === 'reload') { window.location.reload(); return }
    if (mode === 'silent' || !was) return
    set({ updatedElsewhere: true, updateReady: false })
  })
}

async function registerServiceWorker() {
  // El SW pregunta a las pestañas abiertas qué código ejecutan para no borrar cachés que aún usan.
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'GET_ENTRY' && event.ports[0]) event.ports[0].postMessage(entryScript())
  })
  navigator.serviceWorker.startMessages()
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
  } catch { return }
  watchController()
  const watch = (worker: ServiceWorker | null) => worker?.addEventListener('statechange', () => {
    if (worker.state === 'installed') void onWaiting(worker)
  })
  if (registration.waiting) void onWaiting(registration.waiting)
  watch(registration.installing)
  registration.addEventListener('updatefound', () => watch(registration!.installing))
  // Comprobar nuevas versiones al volver a la pestaña y cada 30 minutos, sin recargar.
  const check = () => { if (document.visibilityState === 'visible') void registration?.update().catch(() => undefined) }
  document.addEventListener('visibilitychange', check)
  window.setInterval(check, 30 * 60 * 1000)
}

/** Activa la versión en espera y recarga una sola vez, solo por decisión de la persona y si nada está en curso aquí.
 * Las demás pestañas no se recargan (ver watchController). */
export function applyUpdate(): 'reloading' | 'none' | BusyReason {
  const busy = busyReason()
  if (busy) return busy
  const waiting = registration?.waiting
  if (!waiting) return state.updatedElsewhere ? reloadNow() : 'none'
  expected = 'reload'
  waiting.postMessage({ type: 'SKIP_WAITING' })
  return 'reloading'
}

/** Recarga esta pestaña (tras una actualización hecha desde otra) solo si nada está en curso. */
export function reloadNow(): 'reloading' | BusyReason {
  const busy = busyReason()
  if (busy) return busy
  window.location.reload()
  return 'reloading'
}

export async function promptInstall() {
  if (!deferredPrompt) return
  const prompt = deferredPrompt
  deferredPrompt = null
  await prompt.prompt()
  const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' as const }))
  set({ canInstall: false, ...(choice.outcome === 'accepted' ? { iosInstallHint: false } : {}) })
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const usePwa = () => useSyncExternalStore(subscribe, () => state, () => state)
