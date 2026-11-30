// Modelo puro de Portafolio (M19): tipos, etiqueta y codificación del selector. Sin dependencias de red.
export interface Portfolio { id: string; name: string; description: string | null; is_active: boolean; sort_order: number }
export interface Initiative { id: string; portfolio_id: string; name: string; description: string | null; is_active: boolean; sort_order: number }

/** «Gestión · Beneficiarios finales», «Gestión» o null. */
export function portfolioLabel(s: { portfolios: Portfolio[]; initiatives: Initiative[] }, portfolioId?: string | null, initiativeId?: string | null) {
  const p = s.portfolios.find(x => x.id === portfolioId)
  if (!p) return null
  const i = s.initiatives.find(x => x.id === initiativeId)
  return i ? `${p.name} · ${i.name}` : p.name
}

/** Valor de selector único: '' sin asignar, 'p:<id>' solo portafolio, 'i:<id>' iniciativa (implica su portafolio). */
export const encodePortfolio = (portfolioId?: string | null, initiativeId?: string | null) =>
  initiativeId ? `i:${initiativeId}` : portfolioId ? `p:${portfolioId}` : ''
export function decodePortfolio(value: string, initiatives: Initiative[]): { portfolio_id: string | null; initiative_id: string | null } {
  if (value.startsWith('i:')) { const i = initiatives.find(x => x.id === value.slice(2)); return { portfolio_id: i?.portfolio_id ?? null, initiative_id: i?.id ?? null } }
  if (value.startsWith('p:')) return { portfolio_id: value.slice(2), initiative_id: null }
  return { portfolio_id: null, initiative_id: null }
}

/**
 * Elección explícita de Portafolio → Proyecto/Iniciativa (24/11/2026). `mode` vacío = sin decidir (se exige elegir);
 * `independent` = ticket independiente / sin portafolio; `portfolio` = portafolio obligatorio y proyecto opcional,
 * siempre perteneciente a ese portafolio. Solo UUID del catálogo; nunca nombres escritos libremente.
 */
export interface PortfolioChoice { mode: '' | 'independent' | 'portfolio'; portfolio_id: string | null; initiative_id: string | null }
export const EMPTY_CHOICE: PortfolioChoice = { mode: '', portfolio_id: null, initiative_id: null }
export const choiceFromProject = (p: { portfolio_id?: string | null; initiative_id?: string | null }): PortfolioChoice =>
  p.portfolio_id ? { mode: 'portfolio', portfolio_id: p.portfolio_id, initiative_id: p.initiative_id ?? null } : { mode: 'independent', portfolio_id: null, initiative_id: null }

/** Mensaje de error o null. El proyecto debe pertenecer al portafolio elegido. */
export function validateChoice(c: PortfolioChoice, initiatives: Initiative[]): string | null {
  if (!c.mode) return 'Elige un portafolio o «Ticket independiente / Sin portafolio».'
  if (c.mode === 'independent') return c.portfolio_id || c.initiative_id ? 'Un ticket independiente no lleva portafolio ni proyecto.' : null
  if (!c.portfolio_id) return 'Selecciona el portafolio.'
  if (c.initiative_id && initiatives.find(i => i.id === c.initiative_id)?.portfolio_id !== c.portfolio_id) return 'El proyecto no pertenece al portafolio elegido.'
  return null
}
export const choiceIds = (c: PortfolioChoice) => c.mode === 'portfolio'
  ? { portfolio_id: c.portfolio_id, initiative_id: c.initiative_id } : { portfolio_id: null, initiative_id: null }

/** Ticket UI chooses only an operational project. Its existing parent is derived from the catalog, never invented. */
export function choiceFromInitiative(id: string, initiatives: Initiative[]): PortfolioChoice {
  if (id === 'none') return { mode: 'independent', portfolio_id: null, initiative_id: null }
  const project = initiatives.find(i => i.id === id)
  return project ? { mode: 'portfolio', portfolio_id: project.portfolio_id, initiative_id: project.id } : EMPTY_CHOICE
}

/** Existing parent-only assignments remain unchanged until the user explicitly chooses a project or none. */
export function validateProjectChoice(choice: PortfolioChoice, initiatives: Initiative[]): string | null {
  if (!choice.mode) return 'Selecciona un proyecto o «Sin proyecto».'
  if (choice.mode === 'independent') return choice.portfolio_id || choice.initiative_id ? 'La selección de proyecto no es válida.' : null
  if (!choice.portfolio_id) return 'No se pudo validar la relación del proyecto. Actualiza el catálogo.'
  if (choice.initiative_id && initiatives.find(i => i.id === choice.initiative_id)?.portfolio_id !== choice.portfolio_id)
    return 'No se pudo validar la relación del proyecto. Actualiza el catálogo.'
  return null
}

/**
 * Equipo › Proyectos (30/11/2026). El usuario autorizó usar el portafolio existente «Gestión» como contenedor
 * técnico interno de los proyectos nuevos. Se resuelve por nombre en el catálogo (nunca un UUID fijo) y debe ser
 * exactamente un registro activo; ausencia o duplicidad bloquean la creación sin crear portafolios. El nombre no se
 * muestra en la interfaz. Los proyectos existentes conservan su portfolio_id original al editarlos.
 */
export const PROJECT_CONTAINER_NAME = 'Gestión'
export type ProjectContainer = { ok: true; portfolio_id: string } | { ok: false; reason: 'missing' | 'ambiguous'; message: string }
const sameName = (a: string, b: string) => a.normalize('NFC').trim() === b.normalize('NFC').trim()
export function resolveProjectContainer(portfolios: Portfolio[]): ProjectContainer {
  const matches = portfolios.filter(p => p.is_active && sameName(p.name, PROJECT_CONTAINER_NAME))
  if (matches.length === 1) return { ok: true, portfolio_id: matches[0].id }
  return matches.length === 0
    ? { ok: false, reason: 'missing', message: 'No se puede crear el proyecto: no hay un contenedor interno disponible. Contacta al superadministrador.' }
    : { ok: false, reason: 'ambiguous', message: 'No se puede crear el proyecto: hay más de un contenedor interno configurado. Contacta al superadministrador.' }
}

/** Nombre ya usado por otro proyecto, sin importar su contenedor técnico (la lista es plana y se elige por nombre). */
const nameKey = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('es')
export const projectNameTaken = (initiatives: Initiative[], name: string, exceptId?: string) =>
  !!nameKey(name) && initiatives.some(i => i.id !== exceptId && nameKey(i.name) === nameKey(name))

/** Mensajes de las RPC existentes sin mencionar portafolios ni iniciativas. */
export function projectErrorMessage(message: string): string {
  if (/ya existe/i.test(message)) return 'Ya existe un proyecto con ese nombre.'
  if (/portafolio activo requerido/i.test(message)) return 'No se puede crear el proyecto: el contenedor interno no está disponible. Contacta al superadministrador.'
  if (/no encontrada/i.test(message)) return 'No se encontró el proyecto. Actualiza la página e inténtalo de nuevo.'
  if (/nombre de la iniciativa/i.test(message)) return 'El nombre del proyecto es obligatorio.'
  return /portafolio|iniciativa/i.test(message) ? 'No se pudo guardar el proyecto.' : message
}
