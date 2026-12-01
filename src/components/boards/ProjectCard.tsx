import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { DraggableProvidedDragHandleProps } from '@hello-pangea/dnd'
import Icon from '../ui/Icon'
import type { Project, ProjectFlow, User } from '../../types/database.types'
import { getInitials, PRIORITY_COLORS, PRIORITY_LABEL } from '../../lib/constants'
import { avatarClass, ownerClass, useOwnerColors } from '../../lib/card-colors'
import TicketHierarchy from './TicketHierarchy'
import TicketAge from './TicketAge'
import type { ProductCatalog } from '../../lib/ticket-hierarchy'
import { checklistCount } from '../../lib/board'

interface ProjectWithArea extends Project {
  requests?: { requester_area: string | null; requester_name?: string; request_number?: string; studio_id?: string | null; system_id?: string | null; subsystem_id?: string | null; requested_subsystem_id?: string | null; studio_code_id?: string | null } | null
}

interface Props {
  className?: string
  products?: ProductCatalog
  /** UUID del código interno exacto PROCONT. */
  procontCodeId?: string | null
  project: ProjectWithArea
  flow: ProjectFlow
  onClick: () => void
  onDuplicate?: () => void
  users?: User[]
  selectionMode?: boolean
  dragHandleProps?: DraggableProvidedDragHandleProps | null
  selected?: boolean
  onSelect?: (projectId: string) => void
}

export default function ProjectCard({ project, flow, onClick, users = [], selected, onSelect, selectionMode = false, dragHandleProps, products, onDuplicate, className = '' }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus()
    const close = (e: Event) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(null) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setMenu(null); cardRef.current?.focus() } }
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape) }
  }, [menu])
  const openMenu = (x: number, y: number) => setMenu({ x: Math.max(8, Math.min(x, window.innerWidth - 220)), y: Math.max(8, Math.min(y, window.innerHeight - 65)) })
  const ownerColors = useOwnerColors()
  const owner = ownerClass(ownerColors, flow.assigned_to)

  // Solo tareas incorporadas; las sugerencias y las heredadas de la siembra anterior no cuentan (checklist-progress.ts).
  const { done: checkDone, total: checkTotal } = checklistCount(flow as any)

  // Collect all assigned users across all flows (for dual projects, show both)
  const allFlows: Array<{ assigned_to: string | null; flow_type: string }> =
    (project as any).project_flows ?? [flow]
  const assignedUsers = allFlows
    .filter(f => f.assigned_to)
    .map(f => ({ user: users.find(u => u.id === f.assigned_to), flowType: f.flow_type }))
    .filter((x): x is { user: NonNullable<typeof x.user>; flowType: string } => Boolean(x.user))
    .filter((x, i, arr) => arr.findIndex(y => y.user.id === x.user.id) === i)

  const owners = assignedUsers.length
  const activate = () => selectionMode && onSelect ? onSelect(project.id) : onClick()
  return (
    <>
    <div
      ref={cardRef}
      {...dragHandleProps}
      role="button"
      tabIndex={0}
      aria-label={`${selectionMode ? 'Seleccionar' : 'Abrir'} ${project.title}`}
      aria-pressed={selectionMode ? !!selected : undefined}
      aria-describedby={selectionMode ? 'kanban-selection-help' : dragHandleProps?.['aria-describedby']}
      aria-haspopup={onDuplicate && !selectionMode ? 'menu' : undefined}
      aria-keyshortcuts={onDuplicate && !selectionMode ? 'Shift+F10' : undefined}
      onContextMenu={e => { if (onDuplicate && !selectionMode) { e.preventDefault(); openMenu(e.clientX, e.clientY) } }}
      onClick={activate}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        if (onDuplicate && !selectionMode && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openMenu(r.left + 20, r.top + 20); return }
        // Space keeps the existing keyboard drag in normal Kanban mode.
        if (e.key === 'Enter' || (e.key === ' ' && !dragHandleProps)) {
          e.preventDefault(); e.stopPropagation(); activate()
        }
      }}
      data-ticket-id={project.id}
      data-priority={project.priority}
      data-blocked={project.is_blocked ? 'true' : undefined}
      className={`project-card ${className} relative cursor-pointer group/card prio-${project.priority} ${owner ? `has-owner ${owner}` : ''} ${
        project.is_blocked ? 'is-blocked' : ''} ${selected ? 'is-selected' : ''}`}
    >
      <div className="card-title-row">
        <h3 className="card-title" title={project.title}>
          <span className="card-title-text">{project.title}</span>
          {project.is_blocked && <span className="card-blocked" title={project.blocked_reason || 'Bloqueado'}>
            <Icon name="block" size={16} aria-hidden="true" /><span className="sr-only">Bloqueado</span>
          </span>}
        </h3>
      </div>
      <TicketHierarchy ticket={project} products={products} compact />
      <div className="card-status-row">
        <span className={`card-badge card-priority border ${PRIORITY_COLORS[project.priority]}`} title="Prioridad definitiva asignada por el personal">
          <Icon name="flag" size={12} /><span className="sr-only">Prioridad definitiva: </span>{PRIORITY_LABEL[project.priority] ?? project.priority}
        </span>
        <TicketAge createdAt={project.created_at} compact />
      </div>
      <div className="project-card-footer">
        <div className={`card-progress ${checkTotal > 0 && checkDone === checkTotal ? 'is-complete' : ''}`} aria-label={`Checklist ${checkDone} de ${checkTotal}`}>
          <span className="sr-only">{checkTotal ? 'Checklist' : 'Sin checklist'}</span>
          <span className="card-progress-track" aria-hidden="true"><span className="card-progress-fill" style={{ transform: `scaleX(${checkTotal ? checkDone / checkTotal : 0})` }} /></span>
          <span className="card-progress-label">{checkDone}/{checkTotal}</span>
        </div>

        {owners > 0 && <div className="card-owner">
          {/* Responsables asignados (anillo = color personal persistido en Supabase) */}
          <div className="card-avatars">
            {assignedUsers.map(({ user }) => (
              <div key={user.id} role="img" aria-label={`Responsable: ${user.full_name}`} title={user.full_name}
                className={`card-avatar ${avatarClass(ownerColors, user.id, user.full_name)}`}>
                {getInitials(user.full_name)}
              </div>
            ))}
          </div>
        </div>}
      </div>
    </div>
    {menu && onDuplicate && createPortal(<div ref={menuRef} role="menu" aria-label="Acciones de tarjeta" className="card-context-menu" style={{ left: menu.x, top: menu.y }}
      onKeyDown={e => { if (e.key === 'Tab') { setMenu(null); cardRef.current?.focus() } }}>
      <button role="menuitem" className="ui-button ui-button-secondary" onClick={e => { e.stopPropagation(); setMenu(null); onDuplicate() }}>Duplicar tarjeta</button>
    </div>, document.body)}
    </>
  )
}
