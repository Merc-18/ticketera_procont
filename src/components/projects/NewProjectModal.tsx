import { productPairError } from '../../lib/ticket-hierarchy'
import ControlLabel from '../ui/ControlLabel'
import ModalFocus from '../ui/ModalFocus'
import { useMemo, useRef, useState } from 'react'
import { createRpcAttempt } from '../../lib/rpc-attempt'
import type { InternalTicketInput } from '../../lib/operations'
import { cardOperations, PENDING_CARD_OPERATION } from '../../lib/card-operations'
import DuplicateCardDialog from './DuplicateCardDialog'
import { useUsers } from '../../hooks/useUsers'
import { useCatalogs } from '../../hooks/useCatalogs'
import Icon from '../ui/Icon'
import { PHASE_LABELS } from '../../lib/constants'
import { DEVELOPMENT_PHASES } from '../../lib/board'
import { areasApply } from '../../lib/studio-rules'
import PortfolioProjectFields from '../boards/PortfolioProjectFields'
import { EMPTY_CHOICE, choiceIds, usePortfolios, validateProjectChoice as validateChoice, type PortfolioChoice } from '../../lib/portfolios'
import PrioritySelect from '../ui/PrioritySelect'
import AttachmentPicker from '../requests/AttachmentPicker'
import type { PreparationResult } from '../../lib/attachment-prep'
import { toast } from '../../lib/toast'

/**
 * Alta interna de tickets desde TI (M19). El contrato histórico se conserva, clasificación Producto/Subproducto en la UI.
 *  · «Originado por cliente»: datos de la solicitud (estudio, producto, tipo, prioridad
 *    solicitada, solicitante) más la clasificación del validador (código interno y, solo con el código exacto
 *    PROCONT, área/subárea). El servidor la registra, la clasifica y la aprueba en una sola transacción.
 *  · «Interno u operativo»: trabajo del propio equipo, sin datos de cliente.
 * Ambos: prioridad asignada, responsable, fase inicial, Feature y adjuntos (seleccionar, arrastrar, pegar).
 */
type Mode = InternalTicketInput['mode']
type Priority = InternalTicketInput['priority']
interface Props {
  onClose: () => void
  onCreated: () => void
}
const START_PHASES = DEVELOPMENT_PHASES.filter(p => p !== 'done')

export default function NewProjectModal({ onClose, onCreated }: Props) {
  const { assignableUsers } = useUsers()
  const catalogs = useCatalogs('member')
  const portfolios = usePortfolios()
  const attempt = useRef(createRpcAttempt())
  const lock = useRef(false)
  const [recovery] = useState(() => sessionStorage.getItem(PENDING_CARD_OPERATION))
  const [assignees, setAssignees] = useState<string[]>([])
  const [frozen, setFrozen] = useState(false)
  const [mode, setMode] = useState<Mode>('client')
  const [f, setF] = useState({ title: '', description: '', priority: 'medium' as Priority, observations: '', checklist: '', initial_phase: 'backlog',
    requester_name: '', requester_email: '', studio_id: '', studio_code_id: '',
    system_id: '', subsystem_id: '', request_type_id: '', requested_priority: 'medium' as Priority, area_id: '', subarea_id: '' })
  const set = (patch: Partial<typeof f>) => setF(prev => ({ ...prev, ...patch }))
  const [portfolioChoice, setPortfolioChoice] = useState<PortfolioChoice>(EMPTY_CHOICE)
  const [prepared, setPrepared] = useState<PreparationResult | null>({ items: [], totalBytes: 0, originalBytes: 0, ok: true, error: null })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  const codes = catalogs.codes.filter(c => c.studio_id === f.studio_id)
  const system = catalogs.systems.find(s => s.id === f.system_id)
  const subs = catalogs.subsystems.filter(s => s.system_id === f.system_id)
  const needsSub = !!system?.requires_subproject && subs.length > 0
  const areaApplies = mode === 'client' && areasApply(f.studio_code_id, catalogs.codes)
  const rootAreas = catalogs.areas.filter(a => a.studio_id === f.studio_id && !a.parent_id)
  const subAreas = catalogs.areas.filter(a => a.parent_id === f.area_id)
  const areaRequired = areaApplies && rootAreas.length > 0

  const missing = useMemo(() => {
    const m: string[] = []
    if (!f.title.trim()) m.push('Título')
    if (!f.description.trim()) m.push('Descripción')
    if (!assignees.length) m.push('Responsables')
    if (assignees.some(id => !assignableUsers.some(u => u.id === id))) m.push('Responsables activos válidos')
    if (mode === 'client') {
      if (!f.requester_name.trim()) m.push('Solicitante')
      if (!f.studio_id) m.push('Estudio')
      if (!f.studio_code_id) m.push('Código interno')
      if (!f.system_id) m.push('Producto')
      if (needsSub && !f.subsystem_id) m.push('Subproducto')
      if (!f.request_type_id) m.push('Tipo de solicitud')
      if (areaRequired && !f.area_id) m.push('Área')
    }
    if (validateChoice(portfolioChoice, portfolios.initiatives)) m.push('Feature (o «Sin Feature»)')
    if (mode === 'client') { const error = productPairError(f.system_id, f.subsystem_id, catalogs); if (error) m.push(error) }
    return m
  }, [f, assignees, assignableUsers, mode, needsSub, areaRequired, portfolioChoice, portfolios.initiatives, catalogs.subsystems])

  const close = async () => {
    if (lock.current) return
    const pending = sessionStorage.getItem(PENDING_CARD_OPERATION)
    if (pending) {
      try { const result = await cardOperations.cancel(pending); if (result) onCreated() }
      catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cancelar la operación pendiente.'); return }
    }
    onClose()
  }
  const handleSubmit = async () => {
    if (lock.current) return
    setTouched(true)
    if (missing.length) { setError(`Completa: ${missing.join(', ')}.`); return }
    if (!prepared?.ok) { setError(prepared?.error || 'Espera a que terminen de prepararse los adjuntos.'); return }
    lock.current = true; setSaving(true); setFrozen(true); setError(null)
    try {
      const target = choiceIds(portfolioChoice)
      const receipt = await cardOperations.manual({
        mode, title: f.title, description: f.description, priority: f.priority,
        initial_phase: f.initial_phase, observations: f.observations,
        checklist: f.checklist.split('\n').map(t => t.trim()).filter(Boolean),
        requester_name: f.requester_name || undefined, initiative_id: target.initiative_id,
        ...(mode === 'client' ? { requester_email: f.requester_email || undefined, studio_id: f.studio_id, studio_code_id: f.studio_code_id,
          system_id: f.system_id, subsystem_id: f.subsystem_id || null, request_type_id: f.request_type_id,
          requested_priority: f.requested_priority, area_id: areaApplies ? f.area_id || null : null,
          subarea_id: areaApplies ? f.subarea_id || null : null } : {}),
      }, assignees, prepared.items.map(i => i.file), attempt.current)
      toast.success(receipt.tickets.length === 1 ? `Ticket ${receipt.tickets[0].number} creado${prepared.items.length ? ` con ${prepared.items.length} adjunto(s)` : ''}.` : `${receipt.tickets.length} tarjetas creadas: ${receipt.tickets.map(t => t.number).join(', ')}`)
      onCreated(); onClose()
    } catch (err) { setError(err instanceof Error ? err.message : 'No se pudo confirmar la creación. Reintenta sin cambiar los datos.') }
    finally { lock.current = false; setSaving(false) }
  }

  if (recovery) return <DuplicateCardDialog onClose={onClose} onCreated={() => onCreated()} />

  const req = <span className="text-red-700" aria-hidden="true"> *</span>
  const invalid = (cond: boolean) => (touched && cond ? { 'aria-invalid': true as const } : {})

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center">
      <div role="dialog" aria-modal="true" aria-label="Nuevo ticket" className="modal-panel new-ticket w-full max-w-3xl flex flex-col max-h-[90vh]">
        <ModalFocus onDismiss={() => { void close() }} />
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <div>
            <h2 className="text-lg font-medium text-gray-900"><ControlLabel icon="plus">Nuevo ticket</ControlLabel></h2>
            <p className="text-sm text-gray-600">Board Development · los campos con * son obligatorios.</p>
          </div>
          <button aria-label="Cerrar" disabled={saving} onClick={() => { void close() }}><Icon name="close" size={20} /></button>
        </div>

        <div className="overflow-y-auto flex-1 min-h-0 px-6 py-5">
          <fieldset disabled={saving || frozen} className="space-y-6 min-w-0">
          <fieldset className="new-ticket-mode">
            <legend>Origen del ticket</legend>
            <div role="radiogroup" className="segmented">
              {([['client', 'Originado por cliente', 'Registra una solicitud de un cliente desde el equipo interno.'],
                 ['internal', 'Interno u operativo', 'Trabajo del equipo de TI; sin datos de cliente.']] as const).map(([value, label, hint]) => (
                <label key={value} className={`new-ticket-mode-option ${mode === value ? 'is-on' : ''}`}>
                  <input type="radio" name="ticket-mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
                  <span><strong>{label}</strong><small>{hint}</small></span>
                </label>
              ))}
            </div>
          </fieldset>

          <section className="new-ticket-section" aria-labelledby="nt-what">
            <h3 id="nt-what">Solicitud</h3>
            <label className="nt-field nt-wide" htmlFor="nt-title"><span>Título{req}</span>
              <input id="nt-title" className="ui-input" maxLength={300} value={f.title} onChange={e => set({ title: e.target.value })} placeholder="Resumen breve" {...invalid(!f.title.trim())} />
            </label>
            <label className="nt-field nt-wide" htmlFor="nt-description"><span>Descripción{req}</span>
              <textarea id="nt-description" className="ui-input" rows={4} maxLength={20000} value={f.description} onChange={e => set({ description: e.target.value })}
                placeholder="Qué ocurre o qué se necesita, pasos y resultado esperado" {...invalid(!f.description.trim())} />
            </label>
            {mode === 'client' ? (<>
              <label className="nt-field" htmlFor="nt-requester"><span>Solicitante (cliente){req}</span>
                <input id="nt-requester" className="ui-input" maxLength={200} value={f.requester_name} onChange={e => set({ requester_name: e.target.value })} {...invalid(!f.requester_name.trim())} />
              </label>
              <label className="nt-field" htmlFor="nt-email"><span>Correo del solicitante <small>(opcional)</small></span>
                <input id="nt-email" type="email" className="ui-input" maxLength={320} value={f.requester_email} onChange={e => set({ requester_email: e.target.value })} />
              </label>
              <label className="nt-field" htmlFor="nt-type"><span>Tipo de solicitud{req}</span>
                <select id="nt-type" className="ui-input" value={f.request_type_id} onChange={e => set({ request_type_id: e.target.value })} {...invalid(!f.request_type_id)}>
                  <option value="">Selecciona…</option>
                  {catalogs.requestTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <div className="nt-field"><PrioritySelect id="nt-requested-priority" label="Prioridad solicitada por el cliente" value={f.requested_priority} onChange={v => set({ requested_priority: v as Priority })} /></div>
            </>) : (
              <label className="nt-field nt-wide" htmlFor="nt-requester"><span>Solicitante <small>(opcional; por defecto, tú)</small></span>
                <input id="nt-requester" className="ui-input" maxLength={200} value={f.requester_name} onChange={e => set({ requester_name: e.target.value })} />
              </label>
            )}
          </section>

          {mode === 'client' && (
            <section className="new-ticket-section" aria-labelledby="nt-class">
              <h3 id="nt-class">Clasificación</h3>
              <label className="nt-field" htmlFor="nt-studio"><span>Estudio{req}</span>
                <select id="nt-studio" className="ui-input" value={f.studio_id} onChange={e => set({ studio_id: e.target.value, studio_code_id: '', area_id: '', subarea_id: '' })} {...invalid(!f.studio_id)}>
                  <option value="">Selecciona…</option>
                  {catalogs.studios.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="nt-field" htmlFor="nt-code"><span>Código interno{req}</span>
                <select id="nt-code" className="ui-input" value={f.studio_code_id} disabled={!f.studio_id} onChange={e => set({ studio_code_id: e.target.value, area_id: '', subarea_id: '' })} {...invalid(!f.studio_code_id)}>
                  <option value="">{f.studio_id ? 'Selecciona…' : 'Elige primero el estudio'}</option>
                  {codes.map(c => <option key={c.id} value={c.id}>{c.code}</option>)}
                </select>
              </label>
              <label className="nt-field" htmlFor="nt-system"><span>Producto{req}</span>
                <select id="nt-system" className="ui-input" value={f.system_id} onChange={e => set({ system_id: e.target.value, subsystem_id: '' })} {...invalid(!f.system_id)}>
                  <option value="">Selecciona…</option>
                  {catalogs.systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              {subs.length > 0 && <label className="nt-field" htmlFor="nt-subsystem"><span>Subproducto{needsSub ? req : <small> (opcional)</small>}</span>
                <select id="nt-subsystem" className="ui-input" value={f.subsystem_id} onChange={e => set({ subsystem_id: e.target.value })} {...invalid(needsSub && !f.subsystem_id)}>
                  <option value="">Selecciona…</option>
                  {subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>}
              {areaApplies ? (<>
                <label className="nt-field" htmlFor="nt-area"><span>Área{areaRequired ? req : null}</span>
                  <select id="nt-area" className="ui-input" value={f.area_id} onChange={e => set({ area_id: e.target.value, subarea_id: '' })} {...invalid(areaRequired && !f.area_id)}>
                    <option value="">Selecciona…</option>
                    {rootAreas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="nt-field" htmlFor="nt-subarea"><span>Subárea <small>(opcional)</small></span>
                  <select id="nt-subarea" className="ui-input" value={f.subarea_id} disabled={!subAreas.length} onChange={e => set({ subarea_id: e.target.value })}>
                    <option value="">{subAreas.length ? 'Selecciona…' : 'Sin subáreas'}</option>
                    {subAreas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </>) : f.studio_code_id ? (
                <p className="nt-note nt-wide">Área y subárea solo aplican al código interno PROCONT.</p>
              ) : null}
            </section>
          )}

          <section className="new-ticket-section" aria-labelledby="nt-work">
            <h3 id="nt-work">Gestión interna</h3>
            <div className="nt-field"><PrioritySelect id="nt-priority" label="Prioridad asignada *" value={f.priority} onChange={v => set({ priority: v as Priority })} /></div>
            <fieldset id="nt-assignees" className="nt-field nt-wide" aria-describedby="nt-assignee-count" aria-invalid={touched && !assignees.length || undefined}>
              <legend className="mb-2">Responsables{req}</legend>
              <div className="assignee-check-list">
                {assignableUsers.map(u => <label key={u.id} className="assignee-check-option">
                  <input type="checkbox" name="assignees" value={u.id} checked={assignees.includes(u.id)}
                    onChange={e => setAssignees(previous => e.target.checked ? [...new Set([...previous, u.id])] : previous.filter(id => id !== u.id))} />
                  <span>{u.full_name} <small>({u.role})</small></span>
                </label>)}
              </div>
              <p id="nt-assignee-count" className="text-sm">{assignees.length} {assignees.length === 1 ? 'responsable seleccionado' : 'responsables seleccionados'}</p>
            </fieldset>
            <label className="nt-field" htmlFor="nt-phase"><span>Fase inicial</span>
              <select id="nt-phase" className="ui-input" value={f.initial_phase} onChange={e => set({ initial_phase: e.target.value })}>
                {START_PHASES.map(p => <option key={p} value={p}>{PHASE_LABELS[p] ?? p}</option>)}
              </select>
            </label>
            <div className="nt-wide"><PortfolioProjectFields idPrefix="nt" value={portfolioChoice} onChange={setPortfolioChoice} invalid={touched} /></div>
            <p className="nt-note nt-wide">La antigüedad comienza al crear el ticket en el tablero y se conserva al cambiar de fase o responsable.</p>
          </section>

          <section className="new-ticket-section" aria-label="Contenido adicional">
            <label className="nt-field nt-wide" htmlFor="nt-observations"><span>Observaciones (opcional)</span>
              <textarea id="nt-observations" rows={2} maxLength={10000} className="ui-input" value={f.observations} onChange={e => set({ observations: e.target.value })} />
            </label>
            <label className="nt-field nt-wide" htmlFor="nt-checklist"><span>Checklist inicial (una tarea por línea)</span>
              <textarea id="nt-checklist" rows={3} className="ui-input" value={f.checklist} onChange={e => set({ checklist: e.target.value })} />
            </label>
          </section>
          <section className="new-ticket-section" aria-labelledby="nt-files">
            <h3 id="nt-files">Adjuntos <small>(opcional)</small></h3>
            <div className="nt-wide"><AttachmentPicker onChange={setPrepared} sending={saving} /></div>
          </section>

          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
          </fieldset>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t">
          <p role="status" aria-live="polite" className="text-sm w-full">{assignees.length === 1 ? 'Se creará' : 'Se crearán'} <strong>{new Set(assignees).size} {assignees.length === 1 ? 'tarjeta' : 'tarjetas'}</strong>, una por responsable, con contenido independiente.</p>
          <button disabled={saving} onClick={() => { void close() }} className="ui-button ui-button-quiet">Cancelar</button>
          <button onClick={() => { void handleSubmit() }} disabled={saving} className="ui-button ui-button-primary">
            {saving ? 'Creando…' : frozen ? 'Reintentar creación' : assignees.length > 1 ? 'Crear tarjetas' : 'Crear ticket'}
          </button>
        </div>
      </div>
    </div>
  )
}
