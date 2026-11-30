import { choiceFromInitiative, usePortfolios, type PortfolioChoice } from '../../lib/portfolios'

/**
 * One project selector for the ticket UI. Resolves the technical parent internally for existing RPCs.
 * Preserve historical parent-only and unavailable assignments until an explicit valid change.
 */
export default function PortfolioProjectFields({ idPrefix, value, onChange, disabled, invalid, layout = 'grid' }: {
  idPrefix: string; value: PortfolioChoice; onChange: (v: PortfolioChoice) => void; disabled?: boolean; invalid?: boolean; layout?: 'grid' | 'stack'
}) {
  const { initiatives } = usePortfolios()
  const legacyParentOnly = value.mode === 'portfolio' && !value.initiative_id
  const projectValue = value.mode === 'independent' ? 'none' : value.initiative_id ?? (legacyParentOnly ? 'preserve' : '')
  const projects = initiatives.filter(i => i.is_active || i.id === value.initiative_id)
  return (
    <div className={`portfolio-fields portfolio-fields-${layout}`}>
      <label className="nt-field" htmlFor={`${idPrefix}-project`}><span>Proyecto</span>
        <select id={`${idPrefix}-project`} className="ui-input" value={projectValue} disabled={disabled}
          aria-invalid={invalid && !value.mode ? true : undefined}
          onChange={e => { if (e.target.value !== 'preserve') onChange(choiceFromInitiative(e.target.value, initiatives)) }}>
          <option value="">Selecciona…</option>
          <option value="none">Sin proyecto</option>
          {legacyParentOnly && <option value="preserve">Sin proyecto (mantener registro actual)</option>}
          {value.initiative_id && !projects.some(i => i.id === value.initiative_id) && <option value={value.initiative_id}>Proyecto no disponible (registro actual)</option>}
          {projects.map(i => <option key={i.id} value={i.id}>{i.name}{i.is_active ? '' : ' (inactivo)'}</option>)}
        </select>
      </label>
    </div>
  )
}
