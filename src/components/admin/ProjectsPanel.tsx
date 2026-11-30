import { useEffect, useId, useMemo, useState } from 'react'
import ControlLabel from '../ui/ControlLabel'
import Icon from '../ui/Icon'
import { supabase } from '../../lib/supabase'
import {
  projectErrorMessage, projectNameTaken, refreshPortfolios, resolveProjectContainer, saveInitiative, usePortfolios, type Initiative,
} from '../../lib/portfolios'
import { PRIORITY_COLORS, PRIORITY_LABEL } from '../../lib/constants'
import { toast } from '../../lib/toast'
import { readVerifiedPages } from '../../lib/verified-pagination'

type TicketRow = { id: string; title: string; project_number: string | null; status: string; priority: string; initiative_id: string | null }
type Draft = { id?: string; portfolio_id?: string; name: string; description: string }
const STATUS_ES: Record<string, string> = { active: 'Activo', completed: 'Completado', archived: 'Archivado' }
const plural = (n: number) => `${n} ticket${n === 1 ? '' : 's'}`
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es')

/**
 * Equipo › Proyectos (30/11/2026). Administración plana de proyectos (portfolio_initiatives) sin administración visible
 * de portafolios. Los proyectos nuevos se crean en el contenedor técnico «Gestión», resuelto del catálogo y nunca
 * mostrado; editar o activar/desactivar conserva el portfolio_id original. Escritura solo por save_portfolio_initiative
 * (superadmin/admin, validada en el servidor); el resto del personal consulta. Sin borrado.
 */
export default function ProjectsPanel({ canManage }: { canManage: boolean }) {
  const { portfolios, initiatives, loaded, error } = usePortfolios()
  const [tickets, setTickets] = useState<TicketRow[] | null>(null)
  const [ticketsError, setTicketsError] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [blocked, setBlocked] = useState<string | null>(null)
  const uid = useId()

  const loadTickets = async () => {
    setTickets(null); setTicketsError(false)
    try {
      const data = await readVerifiedPages((from, to) => supabase.from('projects')
        .select('id,title,project_number,status,priority,initiative_id', { count: 'exact' })
        .neq('status', 'deleted').order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to))
      setTickets(data as TicketRow[])
    } catch { setTicketsError(true) }
  }
  useEffect(() => { void loadTickets() }, [])

  // Lista plana: activos primero y luego por nombre, sin importar el contenedor técnico.
  const projects = useMemo(() => [...initiatives].sort((a, b) =>
    Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })), [initiatives])
  const byProject = useMemo(() => {
    const m = new Map<string, TicketRow[]>()
    for (const t of tickets ?? []) if (t.initiative_id) m.set(t.initiative_id, [...(m.get(t.initiative_id) ?? []), t])
    return m
  }, [tickets])
  // Incluye tickets con portafolio histórico pero sin proyecto: se listan aquí, sin agrupar por portafolio.
  const withoutProject = (tickets ?? []).filter(t => !t.initiative_id)
  const q = fold(query.trim())
  const visible = q ? projects.filter(p => fold(`${p.name} ${p.description ?? ''}`).includes(q)) : projects
  const inactive = projects.filter(p => !p.is_active).length

  const run = async (key: string, op: () => Promise<unknown>, ok: string) => {
    setBusy(key)
    try { await op(); toast.success(ok); return true }
    catch (err) { toast.error(projectErrorMessage(err instanceof Error ? err.message : '')); return false }
    finally { setBusy(null) }
  }

  const startCreate = () => {
    const container = resolveProjectContainer(portfolios)
    if (!container.ok) { setBlocked(container.message); setDraft(null); return }
    setBlocked(null); setDraft({ name: '', description: '' })
  }
  const duplicate = !!draft && projectNameTaken(initiatives, draft.name, draft.id)
  const save = async () => {
    if (!draft || !draft.name.trim() || duplicate) return
    const fields = { name: draft.name.trim(), description: draft.description.trim() || null }
    if (draft.id) {
      if (await run('draft', () => saveInitiative({ id: draft.id, portfolio_id: draft.portfolio_id!, ...fields }), 'Proyecto actualizado')) setDraft(null)
      return
    }
    // Se vuelve a resolver al guardar: el catálogo puede haber cambiado desde que se abrió el formulario.
    const container = resolveProjectContainer(portfolios)
    if (!container.ok) { setBlocked(container.message); setDraft(null); return }
    if (await run('draft', () => saveInitiative({ portfolio_id: container.portfolio_id, ...fields }), 'Proyecto creado')) { setDraft(null); setQuery('') }
  }
  const toggle = (p: Initiative) => run(p.id,
    () => saveInitiative({ id: p.id, portfolio_id: p.portfolio_id, name: p.name, description: p.description, is_active: !p.is_active }),
    p.is_active ? 'Proyecto desactivado' : 'Proyecto activado')

  const ticketList = (rows: TicketRow[], label: string, empty: string) => rows.length ? (
    <ul className="project-tickets" aria-label={label}>
      {rows.map(t => (
        <li key={t.id}>
          <span className="card-number">{t.project_number ?? '—'}</span>
          <span className="project-ticket-title">{t.title}</span>
          <span className={`prio-chip ${PRIORITY_COLORS[t.priority] ?? ''}`}>{PRIORITY_LABEL[t.priority] ?? t.priority}</span>
          <span className="project-ticket-status">{STATUS_ES[t.status] ?? t.status}</span>
        </li>
      ))}
    </ul>
  ) : <p className="project-empty">{empty}</p>

  const editor = draft && (
    <form className="project-editor" aria-label={draft.id ? 'Editar proyecto' : 'Nuevo proyecto'} onSubmit={e => { e.preventDefault(); void save() }}>
      <label className="nt-field" htmlFor={`${uid}-name`}><span>Nombre del proyecto <span aria-hidden="true">*</span></span>
        <input id={`${uid}-name`} className="ui-input" maxLength={160} value={draft.name} autoFocus required
          aria-invalid={duplicate || undefined} aria-describedby={duplicate ? `${uid}-dup` : undefined}
          onChange={e => setDraft({ ...draft, name: e.target.value })} />
      </label>
      {duplicate && <p id={`${uid}-dup`} className="field-error">Ya existe un proyecto con ese nombre.</p>}
      <label className="nt-field" htmlFor={`${uid}-description`}><span>Descripción <small>(opcional)</small></span>
        <textarea id={`${uid}-description`} className="ui-input" rows={2} maxLength={4000} value={draft.description}
          onChange={e => setDraft({ ...draft, description: e.target.value })} />
      </label>
      <div className="project-editor-actions">
        <button type="button" className="ui-button ui-button-quiet" onClick={() => setDraft(null)}>Cancelar</button>
        <button type="submit" className="ui-button ui-button-primary" disabled={busy === 'draft' || !draft.name.trim() || duplicate}>
          {busy === 'draft' ? 'Guardando…' : draft.id ? 'Guardar cambios' : 'Crear proyecto'}</button>
      </div>
    </form>
  )

  return (
    <section className="projects-panel" aria-labelledby={`${uid}-title`}>
      <header className="projects-head">
        <div>
          <h2 id={`${uid}-title`} className="projects-title">Proyectos</h2>
          <p className="projects-subtitle">Administra los proyectos y consulta los tickets asociados</p>
          {!canManage && <p className="projects-readonly"><Icon name="eye" size={14} aria-hidden="true" />Solo lectura para tu rol.</p>}
        </div>
        {canManage && (
          <button type="button" className="ui-button ui-button-primary" disabled={!loaded || !!error || (!!draft && !draft.id)} onClick={startCreate}>
            <ControlLabel icon="plus">Nuevo proyecto</ControlLabel>
          </button>
        )}
      </header>

      {error && (
        <div role="alert" className="projects-alert">
          <span>No se pudo cargar el catálogo de proyectos.</span>
          <button type="button" className="ui-button ui-button-quiet" onClick={() => void refreshPortfolios()}>Reintentar</button>
        </div>
      )}
      {blocked && (
        <div role="alert" className="projects-alert">
          <span>{blocked}</span>
          <button type="button" className="ui-button ui-button-quiet" onClick={() => setBlocked(null)}>Entendido</button>
        </div>
      )}
      {draft && !draft.id && editor}

      {projects.length > 0 && (
        <div className="projects-toolbar">
          <label className="projects-search">
            <Icon name="search" size={16} aria-hidden="true" />
            <input type="search" className="ui-input" aria-label="Buscar proyectos" placeholder="Buscar proyecto"
              value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          <p className="projects-summary" aria-live="polite">
            {q ? `${visible.length} de ${projects.length} proyectos` : `${projects.length} proyecto${projects.length === 1 ? '' : 's'}`}
            {!q && inactive > 0 && ` · ${inactive} inactivo${inactive === 1 ? '' : 's'}`}
          </p>
        </div>
      )}

      {!loaded && <p className="project-empty" role="status">Cargando proyectos…</p>}
      {loaded && !error && projects.length === 0 && <p className="project-empty">Aún no hay proyectos.{canManage ? ' Crea el primero con «Nuevo proyecto».' : ''}</p>}
      {q && visible.length === 0 && <p className="project-empty">Ningún proyecto coincide con «{query.trim()}».</p>}
      {ticketsError && (
        <div role="alert" className="projects-alert">
          <span>No se pudieron cargar los tickets asociados.</span>
          <button type="button" className="ui-button ui-button-quiet" onClick={() => void loadTickets()}>Reintentar</button>
        </div>
      )}

      {visible.length > 0 && (
        <ul className="project-list" aria-label="Proyectos">
          {visible.map(p => {
            const rows = byProject.get(p.id) ?? []
            const expanded = open === p.id
            const panelId = `${uid}-${p.id}`
            return (
              <li key={p.id} className={`project-row ${p.is_active ? '' : 'is-inactive'}`}>
                <div className="project-row-main">
                  <button type="button" className="project-toggle" aria-expanded={expanded} aria-controls={panelId}
                    onClick={() => setOpen(expanded ? null : p.id)}>
                    <Icon name="chevron" size={16} className="project-chevron" aria-hidden="true" />
                    <span className="project-text">
                      <span className="project-name" title={p.name}>{p.name}</span>
                      {p.description && <span className="project-desc">{p.description}</span>}
                    </span>
                  </button>
                  <div className="project-meta">
                    <span className={`project-status ${p.is_active ? 'is-on' : 'is-off'}`}>{p.is_active ? 'Activo' : 'Inactivo'}</span>
                    <span className="project-count">{tickets ? plural(rows.length) : '…'}</span>
                    {canManage && (
                      <span className="project-actions">
                        <button type="button" className="ui-button ui-button-quiet" aria-label={`Editar ${p.name}`} disabled={!!busy}
                          onClick={() => { setBlocked(null); setDraft({ id: p.id, portfolio_id: p.portfolio_id, name: p.name, description: p.description ?? '' }) }}>
                          <Icon name="edit" size={16} aria-hidden="true" /><span className="project-action-text">Editar</span></button>
                        <button type="button" className="ui-button ui-button-quiet" aria-label={`${p.is_active ? 'Desactivar' : 'Activar'} ${p.name}`}
                          disabled={!!busy} onClick={() => void toggle(p)}>
                          {busy === p.id ? 'Guardando…' : p.is_active ? 'Desactivar' : 'Activar'}</button>
                      </span>
                    )}
                  </div>
                </div>
                {draft?.id === p.id && editor}
                {expanded && (
                  <div id={panelId} className="project-detail">
                    {tickets ? ticketList(rows, `Tickets de ${p.name}`, 'Aún no hay tickets en este proyecto.')
                      : !ticketsError && <p className="project-empty" role="status">Cargando tickets…</p>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {tickets !== null && (
        <section className="project-orphans" aria-label="Tickets sin proyecto">
          <button type="button" className="project-toggle" aria-expanded={open === 'none'} aria-controls={`${uid}-none`}
            onClick={() => setOpen(open === 'none' ? null : 'none')}>
            <Icon name="chevron" size={16} className="project-chevron" aria-hidden="true" />
            <span className="project-text">
              <span className="project-name">Tickets sin proyecto</span>
              <span className="project-desc">Tickets que aún no tienen un proyecto asignado</span>
            </span>
            <span className="project-count">{plural(withoutProject.length)}</span>
          </button>
          {open === 'none' && (
            <div id={`${uid}-none`} className="project-detail">
              {ticketList(withoutProject, 'Tickets sin proyecto', 'Todos los tickets tienen un proyecto asignado.')}
            </div>
          )}
        </section>
      )}
    </section>
  )
}
