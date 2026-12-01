import { useRef, useState } from 'react'
import ModalFocus from '../ui/ModalFocus'
import { createRpcAttempt } from '../../lib/rpc-attempt'
import { cardOperations, PENDING_CARD_OPERATION, type CardReceipt } from '../../lib/card-operations'
import { errorMessage } from '../../lib/supabase-errors'
import { toast } from '../../lib/toast'

/** Also resolves an interrupted intent before allowing another manual creation or copy. */
export default function DuplicateCardDialog({ sourceId, title, onClose, onCreated }: { sourceId?: string; title?: string; onClose: () => void; onCreated: (receipt: CardReceipt) => void }) {
  const attempt = useRef(createRpcAttempt()), lock = useRef(false)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [recovering] = useState(() => sessionStorage.getItem(PENDING_CARD_OPERATION))
  const run = async (cancel = false) => {
    if (lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      const pending = sessionStorage.getItem(PENDING_CARD_OPERATION)
      const receipt = cancel ? (pending ? await cardOperations.cancel(pending) : undefined)
        : recovering ? await cardOperations.resume(recovering) : await cardOperations.duplicate(sourceId!, attempt.current)
      if (receipt) { toast.success(`${receipt.tickets.length} ${receipt.tickets.length === 1 ? 'tarjeta confirmada' : 'tarjetas confirmadas'}`); onCreated(receipt) }
      onClose()
    } catch (e) { setError(errorMessage(e)) }
    finally { lock.current = false; setBusy(false) }
  }
  return <div className="modal-backdrop fixed inset-0 z-[60] flex items-center justify-center">
    <div role="dialog" aria-modal="true" aria-label={recovering ? 'Operación pendiente' : 'Duplicar tarjeta'} className="modal-panel w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4">
      <ModalFocus onDismiss={() => { if (!lock.current) void run(true) }} />
      <h2 className="text-xl font-semibold">{recovering ? 'Resolver operación pendiente' : 'Duplicar tarjeta'}</h2>
      {recovering ? <p>La confirmación anterior pudo completarse. Reintenta para recuperar su constancia o cancela antes de iniciar otra creación. Si se completó, cancelar recuperará el resultado sin borrar tarjetas.</p>
        : <><p className="break-words">{title}</p><p>Se creará <strong>1 tarjeta interna independiente</strong>, sin responsables. Incluye contenido, Feature, fases, estado, checklist y adjuntos. Los comentarios conservan el autor, la fecha y el ticket de origen como información histórica.</p></>}
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button disabled={busy} className="ui-button ui-button-secondary" onClick={() => { void run(true) }}>Cancelar</button>
        <button disabled={busy} className="ui-button ui-button-primary" onClick={() => { void run() }}>{busy ? 'Procesando…' : recovering ? 'Reintentar confirmación' : 'Duplicar tarjeta'}</button>
      </div>
    </div>
  </div>
}
