// Portafolio (M19, fase 1): nivel superior de organización del trabajo («Gestión») con iniciativas de largo alcance
// («Beneficiarios finales») a las que se asocian los tickets del tablero. Catálogo compartido con revalidación periódica mientras hay consumidores
// (useSyncExternalStore); la escritura pasa por las RPC de M19, que validan rol y auditan en activity_logs.
import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import { errorMessage } from './supabase-errors'

import type { Portfolio, Initiative } from './portfolio-model.ts'
export * from './portfolio-model.ts'
type State = { portfolios: Portfolio[]; initiatives: Initiative[]; loaded: boolean; stale: boolean; error: string | null }

let state: State = { portfolios: [], initiatives: [], loaded: false, stale: false, error: null }
let inFlight: Promise<void> | null = null
const listeners = new Set<() => void>()
const publish = (next: State) => { state = next; listeners.forEach(l => l()) }
// Un único intervalo para todo el catálogo, no uno por tarjeta. No consulta con la pestaña oculta.
const REFRESH_MS = 30_000
let refreshTimer: number | undefined
const refreshVisible = () => { if (document.visibilityState !== 'hidden') void refreshPortfolios() }
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1 && typeof window !== 'undefined') {
    void refreshPortfolios()
    window.addEventListener('focus', refreshVisible)
    document.addEventListener('visibilitychange', refreshVisible)
    refreshTimer = window.setInterval(refreshVisible, REFRESH_MS)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') {
      // The module cache survives route unmounts (including logout). Mark it stale before
      // the next render so persisted filters are not cleared before the revalidation starts.
      if (state.loaded && !state.stale) publish({ ...state, stale: true })
      if (refreshTimer !== undefined) window.clearInterval(refreshTimer)
      refreshTimer = undefined
      window.removeEventListener('focus', refreshVisible)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }
}

export function refreshPortfolios(): Promise<void> {
  if (inFlight) return inFlight
  inFlight = (async () => {
    const [p, i] = await Promise.all([
      supabase.from('portfolios').select('id,name,description,is_active,sort_order').order('sort_order').order('name'),
      supabase.from('portfolio_initiatives').select('id,portfolio_id,name,description,is_active,sort_order').order('sort_order').order('name'),
    ])
    if (p.error || i.error) { publish({ ...state, loaded: true, error: errorMessage(p.error ?? i.error) }); return }
    const next: State = { portfolios: (p.data ?? []) as Portfolio[], initiatives: (i.data ?? []) as Initiative[], loaded: true, stale: false, error: null }
    if (!state.loaded || state.stale || state.error || JSON.stringify(state.portfolios) !== JSON.stringify(next.portfolios)
        || JSON.stringify(state.initiatives) !== JSON.stringify(next.initiatives)) publish(next)
  })().catch(error => {
    publish({ ...state, loaded: true, error: errorMessage(error) })
  }).finally(() => { inFlight = null })
  return inFlight
}

export function usePortfolios() {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw new Error(errorMessage(error))
  return data as T
}
// 30/11/2026: la interfaz no crea, edita ni desactiva portafolios (sin cliente de save_portfolio). Los proyectos se
// guardan con save_portfolio_initiative: alta en el contenedor «Gestión» (resolveProjectContainer) y edición con su padre original.
export const saveInitiative = async (payload: { id?: string; portfolio_id: string; name: string; description?: string | null; is_active?: boolean }) => {
  const row = await rpc<Initiative>('save_portfolio_initiative', { p_payload: payload }); await refreshPortfolios(); return row
}
export const setProjectPortfolio = (projectId: string, portfolioId: string | null, initiativeId: string | null) =>
  rpc<{ portfolio_id: string | null; initiative_id: string | null }>('set_project_portfolio',
    { p_project_id: projectId, p_portfolio_id: portfolioId, p_initiative_id: initiativeId })


/** Export-only snapshot: no hidden mounted subscriber and no duplicate reads on Dashboard → Boards. */
export async function portfolioCatalogForExport(): Promise<{ portfolios: Portfolio[]; initiatives: Initiative[] }> {
  await refreshPortfolios()
  if (state.error) throw new Error('No se pudo cargar la jerarquía completa para exportar.')
  return { portfolios: state.portfolios, initiatives: state.initiatives }
}
