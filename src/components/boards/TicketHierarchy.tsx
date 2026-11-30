import { usePortfolios } from '../../lib/portfolios'
import { EMPTY_PRODUCTS, ticketHierarchyValues, type HierarchyTicket, type ProductCatalog } from '../../lib/ticket-hierarchy'
export default function TicketHierarchy({ ticket, products = EMPTY_PRODUCTS, className = '', compact = false }: { ticket: HierarchyTicket; products?: ProductCatalog; className?: string; compact?: boolean }) {
  const portfolios = usePortfolios()
  const { product, project } = ticketHierarchyValues(ticket, products, portfolios)
  if (!product && !project) return null
  if (compact) {
    return <div className={`card-hierarchy card-hierarchy-compact ${className}`} aria-label="Producto → Proyecto">
      {product && <p className="card-product-line card-tag-product" title={product}>{product}</p>}
      {project && <p className="card-project-line card-tag-project" title={project} aria-label={`Proyecto: ${project}`}>{project}</p>}
    </div>
  }
  return <dl className={`card-hierarchy ticket-hierarchy ${className}`} aria-label="Producto → Proyecto">
    {([['Producto', 'product', product], ['Proyecto', 'project', project]] as const).map(([label, key, name]) => name &&
      <div className="hierarchy-item" key={key}><dt>{label}</dt><dd className={`card-tag card-tag-${key}`}>{name}</dd></div>)}
  </dl>
}
