import type { SupabaseClient } from '@supabase/supabase-js'
import { requireData } from './supabase-errors.ts'
import type { RpcAttempt } from './rpc-attempt.ts'

export type CardReceipt = { operation_id: string; tickets: { id: string; request_id: string; number: string }[] }
export type StagedFile = { path: string; name: string; size_bytes: number; mime_type: string; copy_index: number; file_index: number; source_bucket?: string; source_path?: string }
type Plan = { id: string; state: string; count: number; files: StagedFile[]; result?: CardReceipt }
export const PENDING_CARD_OPERATION = 'ticketera_pending_card_operation'
const BUCKET = 'card-operation-files'
const digest = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('')

/** Uploads precede the single transaction. A lost response is replayed with the same durable intent. */
export function createCardOperations(client: Pick<SupabaseClient, 'rpc' | 'storage'>, pending: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const rpc = async <T,>(name: string, args: Record<string, unknown>): Promise<T> => requireData(await client.rpc(name, args), 'La operación de tarjetas') as T
  async function commit(id: string) {
    const result = await rpc<CardReceipt>('commit_card_operation', { p_operation_id: id })
    if (!result?.tickets?.length || result.operation_id !== id) throw new Error('No se recibió la constancia. Reintenta la confirmación sin crear otra operación.')
    pending.removeItem(PENDING_CARD_OPERATION)
    return result
  }
  async function execute(command: Record<string, unknown>, files: File[], attempt: RpcAttempt, expectCount: number) {
    const metadata = await Promise.all(files.map(async file => ({ name: file.name, size_bytes: file.size, mime_type: file.type, sha256: await digest(file) })))
    const payload = command.kind === 'manual' ? { ...command, files: metadata } : command
    return attempt.run('card_operation', { p_payload: payload }, async args => {
      const plan = await rpc<Plan>('prepare_card_operation', args)
      if (plan.count !== expectCount) throw new Error('Cambió la cantidad de tarjetas. Revisa la selección antes de confirmar.')
      pending.setItem(PENDING_CARD_OPERATION, plan.id)
      if (plan.state === 'committed' && plan.result) { pending.removeItem(PENDING_CARD_OPERATION); return plan.result }
      for (const file of plan.files) {
        let content: Blob
        if (command.kind === 'duplicate') {
          if (!file.source_bucket || !file.source_path) throw new Error('No se pudo resolver el adjunto original. Cancela la operación y revisa su origen.')
          const source = await client.storage.from(file.source_bucket).download(file.source_path)
          if (source.error || !source.data) throw new Error('No se pudo leer un adjunto original. No se creó ninguna copia; reintenta la operación.')
          content = source.data
        } else content = files[file.file_index]
        if (!content || content.size !== Number(file.size_bytes)) throw new Error('El adjunto no coincide con la reserva. No se han confirmado tarjetas.')
        const sent = await client.storage.from(BUCKET).upload(file.path, content, { contentType: file.mime_type, upsert: false })
        if (sent.error) {
          // Also handles a successful upload whose HTTP response was lost. Never overwrite an existing object.
          const previous = await client.storage.from(BUCKET).download(file.path)
          if (previous.error || !previous.data || await digest(previous.data) !== await digest(content))
            throw new Error('No se completaron los adjuntos. Reintenta con los mismos datos o cancela; no se confirmó ninguna creación parcial.')
        }
      }
      return commit(plan.id)
    })
  }
  /**
   * Limpieza de staging abandonado (solo superadmin): el servidor cancela las operaciones pendientes expiradas y devuelve
   * las rutas huérfanas; el borrado se hace por la API de Storage para eliminar también el binario. Idempotente.
   */
  async function cleanupAbandoned(batchSize = 100) {
    const result = await rpc<{ expired: number; paths: string[] }>('expire_card_operations', {})
    const paths = result.paths ?? []
    let removed = 0
    for (let i = 0; i < paths.length; i += batchSize) {
      const batch = paths.slice(i, i + batchSize)
      const done = await client.storage.from(BUCKET).remove(batch)
      // Storage responde 200 aunque RLS no permita borrar nada: se cuenta lo que el servidor confirma como eliminado.
      removed += done.error ? 0 : (done.data?.length ?? 0)
      if (done.error || (done.data?.length ?? 0) !== batch.length)
        throw new Error(`Se eliminaron ${removed} de ${paths.length} archivos temporales. Reintenta la limpieza; es segura de repetir.`)
    }
    return { expired: result.expired ?? 0, removed }
  }
  return {
    cleanupAbandoned,
    manual: async (data: Record<string, unknown>, assignees: string[], files: File[], attempt: RpcAttempt) => {
      const unique = [...new Set(assignees)].sort()
      if (!unique.length) throw new Error('Selecciona al menos un responsable activo.')
      return execute({ kind: 'manual', data, assignees: unique }, files, attempt, unique.length)
    },
    duplicate: (sourceId: string, attempt: RpcAttempt) => execute({ kind: 'duplicate', source_id: sourceId }, [], attempt, 1),
    resume: commit,
    async cancel(id: string) {
      const result = await rpc<{ state: string; paths?: string[]; result?: CardReceipt }>('cancel_card_operation', { p_operation_id: id })
      if (result.state === 'committed') { pending.removeItem(PENDING_CARD_OPERATION); return result.result }
      // Cancellation is durable BEFORE deleting staging files. Failed cleanup can only leave private, unlinked bytes.
      if (result.paths?.length) {
        const removed = await client.storage.from(BUCKET).remove(result.paths)
        if (removed.error) throw new Error('Operación cancelada sin crear tarjetas. Falta limpiar archivos temporales; reintenta Cancelar.')
      }
      pending.removeItem(PENDING_CARD_OPERATION)
      return undefined
    },
  }
}
