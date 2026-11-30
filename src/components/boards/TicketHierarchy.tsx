import { usePortfolios } from '../../lib/portfolios'
import { EMPTY_PRODUCTS, ticketHierarchy, ticketHierarchyValues, type HierarchyTicket, type ProductCatalog } from '../../lib/ticket-hierarchy'
export default function TicketHierarchy({ ticket, products = EMPTY_PRODUCTS, className = '', compact = false }: { ticket: HierarchyTicket; products?: ProductCatalog; className?: string; compact?: boolean }) {
  const portfolios = usePortfolios()
  if (compact) {
    const { product, subproduct, project } = ticketHierarchyValues(ticket, products, portfolios)
    if (!product && !subproduct && !project) return null
    return <div className={`card-hierarchy card-hierarchy-compact ${className}`} aria-label="Producto → Subproducto → Proyecto">
      {(product || subproduct) && <p className={`card-product-line ${product && subproduct ? 'has-product-pair' : ''}`} title={[product, subproduct].filter(Boolean).join(' · ')}>
        {product && <span className="card-tag-product" title={product}>{product}</span>}
        {product && subproduct && <span aria-hidden="true"> · </span>}
        {subproduct && <span className="card-tag-subproduct" title={subproduct}>{subproduct}</span>}
      </p>}
      {project && <p className="card-project-line card-tag-project" title={project} aria-label={`Proyecto: ${project}`}>{project}</p>}
    </div>
  }
  const names = ticketHierarchy(ticket, products, portfolios)
  return <dl className={`card-hierarchy ticket-hierarchy ${className}`} aria-label="Producto → Subproducto → Portafolio → Proyecto">
    {([['Producto', 'product'], ['Subproducto', 'subproduct'], ['Portafolio', 'portfolio'], ['Proyecto', 'project']] as const).map(([label, key]) =>
      <div className="hierarchy-item" key={key}><dt>{label}</dt><dd className={`card-tag ${key === 'portfolio' && !ticket.portfolio_id ? 'card-tag-none' : ''} card-tag-${key === 'subproduct' ? 'subproduct' : key === 'product' ? 'product' : key === 'portfolio' ? 'portfolio' : 'project'}`}>{names[key]}</dd></div>)}
  </dl>
}
