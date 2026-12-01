// Storage REAL en un stack Supabase local aislado (Docker: Postgres, GoTrue, PostgREST, storage-api, Kong).
// Sin producción ni datos reales. Requiere las migraciones del repositorio aplicadas al stack local y las variables
// LOCAL_API_URL, LOCAL_PUBLISHABLE_KEY, LOCAL_SERVICE_KEY (claves de desarrollo del stack local) y LOCAL_DB_URL + PSQL.
import { createClient } from '@supabase/supabase-js'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createCardOperations } from '../../src/lib/card-operations-client.ts'
import { createRpcAttempt } from '../../src/lib/rpc-attempt.ts'

const { LOCAL_API_URL: URL_, LOCAL_PUBLISHABLE_KEY: KEY, LOCAL_SERVICE_KEY: SERVICE, LOCAL_DB_URL: DB, PSQL } = process.env
assert.ok(URL_?.startsWith('http://127.0.0.1') && DB?.includes('@127.0.0.1:'), 'solo stack local')
const sql = text => execFileSync(PSQL, ['-X', '-Atq', '-v', 'ON_ERROR_STOP=1', DB, '-c', text], { encoding: 'utf8' }).trim()
const sha = buf => createHash('sha256').update(Buffer.from(buf)).digest('hex')
const checks = []
const pass = name => { checks.push(name); console.log('PASS ' + name) }
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const run = `storage-real-${Date.now()}`
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) } }

async function user(role) {
  const email = `${role}-${run}@fixture.invalid`, password = randomUUID()
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `QA local ${role}` } })
  if (error) throw error
  const id = data.user.id
  // Perfil por el aprovisionamiento normal; el rol se fija solo en la base local del stack aislado (repetible).
  sql(`SELECT app_private.provision_auth_profile('${id}')`)
  sql(`UPDATE public.users SET role='${role.replace(/2$/, '')}', is_active=true WHERE id='${id}'`)
  const client = createClient(URL_, KEY, { auth: { persistSession: false } })
  const s = await client.auth.signInWithPassword({ email, password }); if (s.error) throw s.error
  return { id, client, ops: createCardOperations(client, memory()) }
}
const download = async (client, bucket, path) => { const r = await client.storage.from(bucket).download(path); return r.error ? null : Buffer.from(await r.data.arrayBuffer()) }

const superadmin = await user('superadmin'), adminUser = await user('admin'), dev = await user('developer'), dev2 = await user('developer2'), viewer = await user('viewer')
pass('Cinco sesiones reales de GoTrue local con perfiles superadmin/admin/developer/developer/viewer')

// 1. Alta manual con 2 responsables y un adjunto real.
const content = Buffer.from(`Adjunto QA ${run}\n`.repeat(50))
const file = new File([content], 'evidencia-qa.txt', { type: 'text/plain' })
const data = { mode: 'internal', title: `QA Storage real ${run}`, description: 'Prueba local aislada', priority: 'medium', checklist: ['Paso 1'] }
const receipt = await adminUser.ops.manual(data, [dev.id, dev2.id, dev.id], [file], createRpcAttempt())
assert.equal(receipt.tickets.length, 2)
for (const t of receipt.tickets) {
  const { data: copies, error } = await adminUser.client.from('card_attachment_copies').select('bucket,path,size_bytes').eq('project_id', t.id)
  assert.ifError(error); assert.equal(copies.length, 1)
  const got = await download(viewer.client, copies[0].bucket, copies[0].path)
  assert.ok(got, 'viewer descarga la copia confirmada'); assert.equal(sha(got), sha(content))
}
const paths = sql(`SELECT string_agg(path,',') FROM public.card_attachment_copies WHERE project_id IN ('${receipt.tickets.map(t => t.id).join("','")}')`).split(',')
assert.equal(new Set(paths).size, 2, 'un objeto independiente por tarjeta')
pass('Alta con 2 responsables (3 seleccionados, deduplicados): 2 tickets, 2 objetos independientes en Storage, SHA-256 idéntico al descargar')

// 2. Duplicado de un ticket con adjunto ordinario en request-attachments (reserva + trigger de cuota reales).
const original = receipt.tickets[0]
const evidence = Buffer.from('Evidencia ordinaria del ticket original\n')
const grant = await adminUser.client.rpc('reserve_board_evidence', { p_project_id: original.id, p_upload_key: randomUUID(), p_file_name: 'ordinaria.txt', p_size_bytes: evidence.length, p_mime_type: 'text/plain' })
assert.ifError(grant.error)
const up = await adminUser.client.storage.from(grant.data.bucket).upload(grant.data.path, evidence, { contentType: 'text/plain', upsert: false })
assert.ifError(up.error)
const dup = await adminUser.ops.duplicate(original.id, createRpcAttempt())
const dupId = dup.tickets[0].id
const { data: dupCopies } = await adminUser.client.from('card_attachment_copies').select('name,bucket,path').eq('project_id', dupId).order('name')
assert.equal(dupCopies.length, 2)
for (const c of dupCopies) {
  const got = await download(adminUser.client, c.bucket, c.path)
  assert.equal(sha(got), sha(c.name === 'ordinaria.txt' ? evidence : content))
}
assert.equal(sql(`SELECT count(*) FROM public.project_flows WHERE project_id='${dupId}' AND assigned_to IS NOT NULL`), '0')
assert.ok(await download(adminUser.client, grant.data.bucket, grant.data.path), 'el original conserva su adjunto')
pass('Duplicado: adjunto de staging y adjunto ordinario copiados como objetos nuevos (SHA-256 idéntico), sin responsables y con el original intacto')

// 3. Aislamiento: staging pendiente solo legible por su autor; viewer no puede operar.
const intent = randomUUID()
const plan = await adminUser.client.rpc('prepare_card_operation', { p_payload: { kind: 'manual', data, assignees: [dev.id], files: [{ name: 'abandonado.txt', size_bytes: content.length, mime_type: 'text/plain' }] }, p_idempotency_key: intent })
assert.ifError(plan.error)
const stagingPath = plan.data.files[0].path
assert.ifError((await adminUser.client.storage.from('card-operation-files').upload(stagingPath, content, { contentType: 'text/plain', upsert: false })).error)
assert.ok(await download(adminUser.client, 'card-operation-files', stagingPath), 'el autor lee su staging')
assert.equal(await download(dev2.client, 'card-operation-files', stagingPath), null, 'otro usuario no lee staging ajeno')
assert.equal(await download(viewer.client, 'card-operation-files', stagingPath), null, 'viewer no lee staging')
const vp = await viewer.client.rpc('prepare_card_operation', { p_payload: { kind: 'duplicate', source_id: original.id }, p_idempotency_key: randomUUID() })
assert.ok(vp.error && /42501|permission|permiso/i.test(`${vp.error.code} ${vp.error.message}`), 'viewer no prepara operaciones')
pass('Aislamiento real: staging pendiente legible solo por su autor (developer y viewer reciben denegación); viewer no puede preparar operaciones')

// 4. Limpieza de staging abandonado: solo superadmin, por API de Storage, sin tocar copias confirmadas.
sql(`UPDATE app_private.card_operations SET expires_at=clock_timestamp()-interval '1 minute' WHERE id='${plan.data.id}'`)
const denied = await adminUser.client.rpc('expire_card_operations', {})
assert.ok(denied.error && /42501|permission|permiso/i.test(`${denied.error.code} ${denied.error.message}`), 'admin no ejecuta la limpieza')
const before = Number(sql(`SELECT count(*) FROM storage.objects WHERE bucket_id='card-operation-files'`))
// Huérfanos esperados: staging cancelado o pendiente expirado, sin copia confirmada, cuyo objeto existe (incluye restos de ejecuciones previas).
const orphans = Number(sql(`SELECT count(*) FROM app_private.card_operation_files f JOIN app_private.card_operations o ON o.id=f.operation_id
  WHERE (o.state='cancelled' OR (o.state='pending' AND o.expires_at<=clock_timestamp())) AND NOT EXISTS(SELECT 1 FROM public.card_attachment_copies a WHERE a.file_id=f.id)
  AND EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='card-operation-files' AND s.name=f.path)`))
assert.ok(orphans >= 1)
const cleaned = await superadmin.ops.cleanupAbandoned()
assert.deepEqual(cleaned, { expired: 1, removed: orphans })
assert.equal(Number(sql(`SELECT count(*) FROM storage.objects WHERE bucket_id='card-operation-files'`)), before - orphans)
assert.equal(await download(adminUser.client, 'card-operation-files', stagingPath), null, 'el binario abandonado ya no existe')
assert.equal(sql(`SELECT state FROM app_private.card_operations WHERE id='${plan.data.id}'`), 'cancelled')
for (const p of [...paths, ...dupCopies.map(c => c.path)]) assert.ok(await download(adminUser.client, 'card-operation-files', p), 'copias confirmadas intactas')
assert.deepEqual(await superadmin.ops.cleanupAbandoned(), { expired: 0, removed: 0 })
const retry = await adminUser.client.rpc('commit_card_operation', { p_operation_id: plan.data.id })
assert.ok(retry.error, 'una operación limpiada no se puede confirmar')
pass('Limpieza real: solo superadmin; cancela la operación expirada, borra su binario por la API de Storage, conserva las copias confirmadas, es idempotente y bloquea la confirmación posterior')

console.log(JSON.stringify({ pass: checks.length, fail: 0, storage_api: 'supabase/storage-api local', checks }, null, 1))
