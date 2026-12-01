// Prueba de la reversión de 20261201173018 en el stack Supabase local (Storage real). Ejecutar tras storage_real_local.mjs.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const { LOCAL_API_URL: URL_, LOCAL_PUBLISHABLE_KEY: KEY, LOCAL_SERVICE_KEY: SERVICE, LOCAL_DB_URL: DB, PSQL } = process.env
assert.ok(URL_?.startsWith('http://127.0.0.1') && DB?.includes('@127.0.0.1:'), 'solo stack local')
const sql = text => execFileSync(PSQL, ['-X', '-Atq', '-v', 'ON_ERROR_STOP=1', DB, '-c', text], { encoding: 'utf8' }).trim()
const checks = [], pass = n => { checks.push(n); console.log('PASS ' + n) }
const counts = () => sql(`SELECT concat_ws('|',(SELECT count(*) FROM public.projects),(SELECT count(*) FROM public.requests),(SELECT count(*) FROM public.card_attachment_copies),(SELECT count(*) FROM public.card_comment_history),(SELECT count(*) FROM storage.objects),(SELECT count(*) FROM public.request_events))`)

const before = counts()
assert.ok(Number(sql('SELECT count(*) FROM public.card_attachment_copies')) > 0, 'hay datos creados por las operaciones nuevas')
execFileSync(PSQL, ['-X', '-q', '-v', 'ON_ERROR_STOP=1', DB, '-f', new URL('../rollback/20261201173018_pre_pwa_card_operations_down.sql', import.meta.url).pathname])
assert.equal(counts(), before)
pass('La reversión se aplica en una transacción y conserva tickets, solicitudes, copias, historial, objetos y eventos')

assert.equal(sql(`SELECT count(*) FROM pg_proc WHERE proname IN ('prepare_card_operation','commit_card_operation','cancel_card_operation','expire_card_operations','card_operation_file_allowed','guard_card_operation_object','enforce_card_operation_object','card_copy_authorized')`), '0')
assert.equal(sql(`SELECT count(*) FROM pg_policies WHERE policyname LIKE 'card_operation_%'`), '0')
assert.equal(sql(`SELECT count(*) FROM pg_trigger WHERE tgname IN ('guard_card_operation_object','card_operation_final_size')`), '0')
assert.equal(sql(`SELECT has_table_privilege('authenticated','public.card_attachment_copies','SELECT')`), 'f')
const norm = s => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim()
const main = readFileSync(new URL('../migrations/20261118000800_board_operations.sql', import.meta.url), 'utf8')
for (const fn of ['board_project_guard', 'board_flow_guard']) {
  const body = main.match(new RegExp(`FUNCTION app_private\\.${fn}\\(\\).*?AS \\$\\$(.*?)\\$\\$;`, 's'))[1]
  assert.equal(norm(sql(`SELECT prosrc FROM pg_proc WHERE proname='${fn}'`)), norm(body), fn)
}
pass('Sin RPC, políticas ni triggers nuevos; guardas idénticas a main; copias e historial inertes (sin GRANT)')

// El frontend anterior sigue operativo: alta interna y adjunto real por reserva en request-attachments.
const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const email = `rollback-${Date.now()}@fixture.invalid`, password = randomUUID()
const { data } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
sql(`SELECT app_private.provision_auth_profile('${data.user.id}')`); sql(`UPDATE public.users SET role='admin',is_active=true WHERE id='${data.user.id}'`)
const c = createClient(URL_, KEY, { auth: { persistSession: false } }); await c.auth.signInWithPassword({ email, password })
const t = await c.rpc('create_internal_ticket', { p_payload: { mode: 'internal', title: 'Tras reversión', description: 'Flujo anterior', priority: 'medium', assigned_dev: data.user.id }, p_idempotency_key: randomUUID() })
assert.ifError(t.error)
const body = Buffer.from('Adjunto tras reversión\n')
const g = await c.rpc('reserve_board_evidence', { p_project_id: t.data.project.id, p_upload_key: randomUUID(), p_file_name: 'tras-reversion.txt', p_size_bytes: body.length, p_mime_type: 'text/plain' })
assert.ifError(g.error)
assert.ifError((await c.storage.from(g.data.bucket).upload(g.data.path, body, { contentType: 'text/plain', upsert: false })).error)
const d = await c.storage.from(g.data.bucket).download(g.data.path)
assert.equal(createHash('sha256').update(Buffer.from(await d.data.arrayBuffer())).digest('hex'), createHash('sha256').update(body).digest('hex'))
assert.ok((await c.rpc('prepare_card_operation', { p_payload: { kind: 'duplicate', source_id: t.data.project.id }, p_idempotency_key: randomUUID() })).error, 'la RPC nueva ya no existe')
pass('Flujo anterior operativo tras la reversión: create_internal_ticket y adjunto real en request-attachments (SHA-256 verificado)')
console.log(JSON.stringify({ pass: checks.length, fail: 0, checks }, null, 1))
