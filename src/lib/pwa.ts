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

let state: PwaState = { online: nav?.onLine ?? true, reconnected: false, updateReady: false, canInstall: false,
  iosInstallHint: false, standalone: false }
let deferredPrompt: InstallPrompt | null = null
let registration: ServiceWorkerRegistration | null = null
let reconnectTimer: number | undefined
const set = (patch: Partial<PwaState>) => { state = { ...state, ...patch }; listeners.forEach(l => l()) }

/** Hay una operación de tarjetas pendiente de confirmar: recargar ahora podría interrumpirla. */
export const operationInProgress = () => { try { return !!sessionStorage.getItem(PENDING_CARD_OPERATION) } catch { return false } }

export function initPwa() {
  if (typeof window === 'undefined') return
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
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void registerServiceWorker()
}

const workerVersion = (worker: ServiceWorker) => new Promise<string | null>(resolve => {
  const channel = new MessageChannel()
  const timer = window.setTimeout(() => resolve(null), 3000)
  channel.port1.onmessage = e => { window.clearTimeout(timer); resolve(typeof e.data === 'string' ? e.data : null) }
  worker.postMessage({ type: 'GET_VERSION' }, [channel.port2])
})

/** Hay una versión en espera: si esta página ya ejecuta ese código (carga nueva), se activa en silencio; si la página
 * sigue con código anterior (pestaña abierta durante un despliegue), se avisa y la persona decide cuándo recargar. */
async function onWaiting(worker: ServiceWorker | null) {
  if (!worker || !navigator.serviceWorker.controller) return
  if ((await workerVersion(worker)) === __BUILD_VERSION__) { worker.postMessage({ type: 'SKIP_WAITING' }); return }
  set({ updateReady: true })
}

async function registerServiceWorker() {
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
  } catch { return }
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

/** Activa la versión en espera y recarga una sola vez, solo por decisión de la persona y sin operaciones pendientes. */
export function applyUpdate(): 'reloading' | 'busy' | 'none' {
  if (operationInProgress()) return 'busy'
  const waiting = registration?.waiting
  if (!waiting) return 'none'
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; window.location.reload() } })
  waiting.postMessage({ type: 'SKIP_WAITING' })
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
