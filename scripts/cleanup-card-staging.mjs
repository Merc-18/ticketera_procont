// Limpieza de staging abandonado de operaciones de tarjetas (PRE-PWA). La ejecuta un superadmin con su propia sesión:
//   node scripts/cleanup-card-staging.mjs        (usa VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY de .env.local)
// El servidor cancela las operaciones pendientes expiradas y lista solo rutas huérfanas; el borrado usa la API de Storage.
// Idempotente y segura de repetir. No guarda contraseñas ni tokens.
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { Writable } from 'node:stream'
import readline from 'node:readline'
import { createCardOperations } from '../src/lib/card-operations-client.ts'

const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')
  .map(l => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map(m => [m[1], m[2].replace(/^['"]|['"]$/g, '')]))
function ask(question, hidden) {
  process.stdout.write(question)
  let muted = hidden
  const output = new Writable({ write(chunk, _e, cb) { if (!muted) process.stdout.write(chunk); cb() } })
  const rl = readline.createInterface({ input: process.stdin, output, terminal: true })
  return new Promise(res => rl.question('', a => { muted = false; rl.close(); if (hidden) process.stdout.write('\n'); res(a.trim()) }))
}
const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } })
const { error } = await client.auth.signInWithPassword({ email: await ask('Correo superadmin: '), password: await ask('Contraseña (no se muestra): ', true) })
if (error) { console.error('No se pudo iniciar sesión:', error.message); process.exit(1) }
const memory = new Map()
const ops = createCardOperations(client, { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v), removeItem: k => memory.delete(k) })
try {
  const r = await ops.cleanupAbandoned()
  console.log(`Operaciones expiradas canceladas: ${r.expired}. Archivos temporales eliminados: ${r.removed}.`)
} catch (e) { console.error(e instanceof Error ? e.message : e); process.exitCode = 1 }
finally { await client.auth.signOut() }
