import type { Portfolio, Initiative } from './portfolio-model'
export interface ProductCatalog {
  systems: { id: string; name: string }[]
  subsystems: { id: string; system_id: string; name: string }[]
}
export interface TicketClassification {
  system_id?: string | null
  subsystem_id?: string | null
  requested_subsystem_id?: string | null
}
export interface HierarchyTicket {
  portfolio_id?: string | null
  initiative_id?: string | null
  requests?: TicketClassification | TicketClassification[] | null
}
export const EMPTY_PRODUCTS: ProductCatalog = { systems: [], subsystems: [] }
export function productPairError(systemId: string | null | undefined, subId: string | null | undefined, catalog: ProductCatalog): string | null {
  if (!subId) return null
  return catalog.subsystems.some(s => s.id === subId && s.system_id === systemId) ? null : 'El subproducto no pertenece al producto seleccionado.'
}
/** Functional hierarchy: product → subproduct → operational project → ticket → checklist. Cards intentionally omit subproduct. */
export function ticketHierarchyValues(ticket: HierarchyTicket, products: ProductCatalog, portfolios: { portfolios: Portfolio[]; initiatives: Initiative[] }) {
  const request = Array.isArray(ticket.requests) ? ticket.requests[0] : ticket.requests
  const sid = request?.system_id
  const subId = request?.subsystem_id ?? request?.requested_subsystem_id
  const product = products.systems.find(s => s.id === sid)
  const subproduct = products.subsystems.find(s => s.id === subId && s.system_id === sid)
  const initiative = portfolios.initiatives.find(i => i.id === ticket.initiative_id && i.portfolio_id === ticket.portfolio_id)
  return { product: product?.name.trim() || null,
    subproduct: subproduct?.name.trim() || null, project: initiative?.name.trim() || null }
}
/** Exports preserve empty cells; the technical parent relationship is never a visible dimension. */
export function ticketHierarchy(ticket: HierarchyTicket, products: ProductCatalog, portfolios: { portfolios: Portfolio[]; initiatives: Initiative[] }) {
  const values = ticketHierarchyValues(ticket, products, portfolios)
  return {
    product: values.product ?? '',
    subproduct: values.subproduct ?? '',
    project: values.project ?? '',
  }
}
