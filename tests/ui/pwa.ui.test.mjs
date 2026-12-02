// PWA-01 (01/12/2026): instalación, standalone, Cache Storage, aislamiento entre usuarios, desconexión y actualización.
// Builds de PRODUCCIÓN reales (Vite) servidas desde un servidor estático local; Supabase sustituido por fixtures locales.
// Todo es Chromium emulado en escritorio: no son pruebas en dispositivos físicos ni en Safari/iOS real.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { readFile, readdir, stat } from 'node:fs/promises'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, extname } from 'node:path'
import { build } from 'vite'
import { chromium } from 'playwright-core'
import { startFixtureServer, SIMULATED_PASSWORD } from './fixture-server.mjs'
import { installVisualFixtures } from './ux-fixtures.mjs'
import { installKanbanFixtures, kanbanProjects } from './kanban-attachments-fixtures.mjs'
import { createBoardState, installBoardFixtures } from './boards-dashboard-fixtures.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SHOTS = process.env.PWA_SHOTS
const V1 = '202612011700', V2 = '202612011701', V3 = '202612011702', ROLLBACK = 'rollback'
// V1B: mismo minuto que V1 pero contenido distinto (otra configuración): debe tratarse como versión nueva.
const V1B = 'v1b'
const OUT = Object.fromEntries([V1, V2, V3, V1B, ROLLBACK].map(v => [v, join(ROOT, '.pwa-test-dist', v)]))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.txt': 'text/plain' }
let fixture, server, origin, browser, current = V1, failSw = false, swFrom = null

before(async () => {
  fixture = await startFixtureServer()
  Object.assign(process.env, { VITE_SUPABASE_URL: fixture.url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_simulada_solo_pruebas', VITE_CLIENT_PORTAL_MOCK: '0', VITE_CLIENT_LOGIN_ENABLED: '1' })
  for (const v of [V1, V2, V3, V1B, ROLLBACK]) {
    process.env.TICKETERA_BUILD_VERSION = v === ROLLBACK ? '202612011703' : v === V1B ? V1 : v
    if (v === ROLLBACK) process.env.TICKETERA_PWA_ROLLBACK = '1'
    process.env.VITE_CLIENT_LOGIN_ENABLED = v === V1B ? '0' : '1'
    await build({ root: ROOT, logLevel: 'error', mode: 'production', build: { outDir: OUT[v], emptyOutDir: true } })
  }
  delete process.env.TICKETERA_BUILD_VERSION; delete process.env.TICKETERA_PWA_ROLLBACK; process.env.VITE_CLIENT_LOGIN_ENABLED = '1'
  // Servidor estático con la misma política que Vercel: archivo si existe; si no, index.html (SPA).
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    // Escritura lenta: cabeceras inmediatas y cuerpo 1,5 s después (fetch ya resolvió, el cuerpo sigue pendiente).
    if (path === '/__slow-write') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"ok":'); setTimeout(() => res.end('true}'), 1500); return }
    if (path === '/sw.js' && failSw) { res.writeHead(503); res.end(); return } // /sw.js inalcanzable (servidor caído)
    let file = join(OUT[path === '/sw.js' && swFrom ? swFrom : current], path)
    try { if (!(await stat(file)).isFile()) throw new Error() } catch { file = join(OUT[current], 'index.html') }
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }
    if (path === '/sw.js') headers['Cache-Control'] = 'no-cache, no-store, must-revalidate'
    res.writeHead(200, headers); res.end(await readFile(file))
  }).listen(0, '127.0.0.1')
  await new Promise(r => server.once('listening', r))
  origin = `http://127.0.0.1:${server.address().port}`
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined })
})
after(async () => { await browser?.close(); server?.close(); await fixture?.close() })

async function context(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'es-PE', serviceWorkers: 'allow', ...opts })
  await ctx.addInitScript(t => { try { localStorage.setItem('ticketera-theme', t) } catch {} }, opts.theme ?? 'light')
  const page = await ctx.newPage(); page.errors = []; page.on('pageerror', e => page.errors.push(e.message))
  await installVisualFixtures(page, fixture.url); await installKanbanFixtures(page, fixture.url)
  await installBoardFixtures(page, fixture.url, createBoardState())
  return { ctx, page }
}
const swReady = page => page.evaluate(async () => { await navigator.serviceWorker.ready; return !!navigator.serviceWorker.controller })
// Las cachés se llaman ticketera-static-<versión>-<identidad>; las pruebas comparan por versión visible.
const cacheVersions = page => page.evaluate(async () => (await caches.keys()).map(k => k.replace(/-[0-9a-f]{8}$/, '')).sort())
const waitCaches = (page, versions) => page.waitForFunction(async expected => (await caches.keys()).map(k => k.replace(/-[0-9a-f]{8}$/, '')).sort().join() === expected,
  versions.map(v => `ticketera-static-${v}`).sort().join(), { timeout: 10000 })
async function cacheInventory(page) {
  return page.evaluate(async () => {
    const out = {}
    for (const name of await caches.keys()) {
      const cache = await caches.open(name); out[name.replace(/-[0-9a-f]{8}$/, '')] = []
      for (const req of await cache.keys()) { const res = await cache.match(req); out[name.replace(/-[0-9a-f]{8}$/, '')].push({ url: req.url, body: await res.clone().text() }) }
    }
    return out
  })
}
async function login(page, email) {
  await page.goto(origin + '/portal')
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  await page.fill('#staff-modal-email', email); await page.fill('#staff-modal-password', SIMULATED_PASSWORD)
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click()
  await page.locator('nav[aria-label="Secciones"]').waitFor()
}
const shot = (page, name) => SHOTS && (mkdirSync(SHOTS, { recursive: true }), page.screenshot({ path: `${SHOTS}/${name}.png` }))

test('Instalable: manifest válido, iconos oficiales, Service Worker con control y sin errores de instalabilidad (Chromium)', async () => {
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); assert.equal(await swReady(page), false, 'primera carga sin controlador')
  await page.reload(); assert.equal(await swReady(page), true, 'tras recargar el SW controla la página')
  const manifest = await (await page.request.get(origin + '/manifest.webmanifest')).json()
  assert.equal(manifest.display, 'standalone'); assert.equal(manifest.start_url, '/'); assert.equal(manifest.scope, '/')
  for (const icon of manifest.icons) assert.equal((await page.request.get(origin + icon.src)).status(), 200, icon.src)
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512'))
  const incognito = await (await ctx.newCDPSession(page)).send('Page.getInstallabilityErrors')
  // Según la versión de Chromium, en incógnito aparece 'in-incognito' o ninguno; cualquier otro error es un fallo.
  assert.deepEqual(incognito.installabilityErrors.map(e => e.errorId).filter(id => id !== 'in-incognito'), [], 'en incógnito, como mucho, falta el perfil persistente')
  const profile = mkdtempSync(join(tmpdir(), 'ticketera-pwa-'))
  const persistent = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, serviceWorkers: 'allow' })
  const ppage = persistent.pages()[0] ?? await persistent.newPage()
  await ppage.goto(origin + '/portal'); await ppage.evaluate(() => navigator.serviceWorker.ready); await ppage.reload(); await ppage.evaluate(() => navigator.serviceWorker.ready)
  const { installabilityErrors } = await (await persistent.newCDPSession(ppage)).send('Page.getInstallabilityErrors')
  assert.deepEqual(installabilityErrors, [], JSON.stringify(installabilityErrors))
  await persistent.close(); rmSync(profile, { recursive: true, force: true })
  assert.equal(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'), '/icons/apple-touch-icon.png')
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Cache Storage: solo estáticos públicos y ningún dato; aislamiento entre dos usuarios en el mismo dispositivo', async () => {
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  await login(page, 'superadmin@simulado.invalid')
  await page.getByRole('button', { name: /^Boards/ }).click(); await page.locator('.project-card').first().waitFor()
  await page.locator('.project-card').first().click(); await page.getByRole('dialog').first().waitFor(); await page.keyboard.press('Escape')
  const session = await page.evaluate(() => { const k = Object.keys(localStorage).find(k => /-auth-token$/.test(k)); return JSON.parse(localStorage.getItem(k)) })
  assert.ok(session?.access_token && session?.refresh_token, 'sesión real del cliente Supabase')
  const first = await cacheInventory(page)
  assert.deepEqual(Object.keys(first), [`ticketera-static-${V1}`], 'una sola caché versionada')
  const entries = first[`ticketera-static-${V1}`]
  for (const { url, body } of entries) {
    const u = new URL(url)
    assert.equal(u.origin, origin, `solo propio origen: ${url}`)
    assert.match(u.pathname, /^\/($|assets\/|fonts\/|brand\/|icons\/|manifest\.webmanifest$)/, url)
    assert.equal(u.search, '', `sin parámetros: ${url}`)
    assert.ok(!url.startsWith(fixture.url), `ninguna respuesta de Supabase: ${url}`)
    // Cuerpo COMPLETO. La URL de Supabase no se busca en los cuerpos: es configuración pública que Vite incrusta en el
    // bundle (VITE_SUPABASE_URL) y que cualquiera descarga; los datos de Supabase se excluyen por origen (línea anterior).
    for (const secret of [session.access_token, session.refresh_token, 'superadmin@simulado.invalid', kanbanProjects[0].title])
      assert.ok(!body.includes(secret), `${url} no contiene ${secret}`)
  }
  assert.ok(entries.some(e => /\/assets\/index-.*\.js$/.test(e.url)), 'el bundle principal queda en caché para el shell')
  // Cierre de sesión y otro usuario: la caché no acumula nada propio de ninguno de los dos.
  await page.getByRole('button', { name: /Cerrar Sesión/ }).click(); await page.waitForURL(/portal|\/$/)
  await login(page, 'developer@simulado.invalid')
  await page.getByRole('button', { name: /^Boards/ }).click(); await page.locator('.project-card').first().waitFor()
  const second = await cacheInventory(page)
  const urls = second[`ticketera-static-${V1}`].map(e => e.url)
  for (const { url, body } of second[`ticketera-static-${V1}`]) for (const s of ['superadmin@simulado.invalid', 'developer@simulado.invalid', session.access_token, session.refresh_token])
    assert.ok(!body.includes(s), `${url} sin datos de usuario`)
  assert.ok(urls.every(u => new URL(u).origin === origin))
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Desconexión: aviso visible, recarga sin red con el shell en caché y aviso de conexión recuperada', async () => {
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).waitFor()
  await ctx.setOffline(true)
  await page.getByRole('status').filter({ hasText: /Sin conexión/ }).waitFor()
  await shot(page, 'offline-light-1440')
  await ctx.setOffline(false)
  await page.getByRole('status').filter({ hasText: /Conexión recuperada/ }).waitFor()
  await page.getByRole('status').filter({ hasText: /Conexión recuperada/ }).waitFor({ state: 'detached', timeout: 8000 })
  // Recarga sin red: el shell público y el bundle salen de Cache Storage.
  await ctx.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).waitFor()
  assert.match(await page.getByTestId('build-version').innerText(), new RegExp(V1), 'el shell carga sin red desde Cache Storage')
  await ctx.setOffline(false)
  await ctx.close()
})

const controllerVersion = page => page.evaluate(() => new Promise(resolve => {
  const ch = new MessageChannel(); ch.port1.onmessage = e => resolve(e.data); navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [ch.port2])
}))

test('Actualización con pestaña abierta: avisa, espera a la persona, se bloquea con una operación pendiente y limpia la caché anterior', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  assert.equal(await controllerVersion(page), V1)
  current = V2 // nuevo despliegue mientras la pestaña sigue abierta con el código anterior
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update()) // = comprobación periódica o al volver a la pestaña
  await page.getByRole('status').filter({ hasText: /nueva versión/ }).waitFor({ timeout: 20000 })
  const notice = page.locator('.pwa-notice.is-update')
  assert.equal(await controllerVersion(page), V1, 'la versión anterior sigue activa hasta que la persona decida')
  assert.match(await page.getByTestId('build-version').innerText(), new RegExp(V1), 'no se recarga sola')
  await page.waitForTimeout(400); await shot(page, 'update-light-1440')
  await page.evaluate(() => sessionStorage.setItem('ticketera_pending_card_operation', 'op-pendiente'))
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByText(/Termina la operación de tarjetas en curso/).waitFor()
  assert.equal(await controllerVersion(page), V1, 'con una operación pendiente no se activa ni recarga')
  await page.evaluate(() => sessionStorage.removeItem('ticketera_pending_card_operation'))
  // Escritura cuyo cuerpo aún no llega (fetch ya resolvió con las cabeceras): sigue bloqueando.
  await page.evaluate(() => { window.__slow = fetch('/__slow-write', { method: 'POST' }).then(r => r.json()) })
  await page.waitForTimeout(400)
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByText(/Espera a que terminen de guardarse los cambios/).waitFor()
  assert.equal(await controllerVersion(page), V1, 'con una escritura en curso no se activa ni recarga')
  await page.evaluate(() => window.__slow); await page.waitForTimeout(400)
  // Formulario con cambios sin guardar (acceso del equipo): tampoco se recarga hasta guardarlo o cerrarlo,
  // ni siquiera tras un envío fallido (credenciales rechazadas): el borrador sigue en pantalla.
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  await page.fill('#staff-modal-email', 'persona@simulado.invalid'); await page.fill('#staff-modal-password', 'clave-incorrecta')
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click()
  await page.getByRole('dialog').getByRole('alert').waitFor(); await page.waitForTimeout(400)
  // Con el diálogo abierto el aviso queda debajo (no se puede pulsar). La lógica de bloqueo se comprueba además con un
  // clic programático (sin comprobación de visibilidad), por si el formulario editado no estuviera en un diálogo.
  const updateButton = notice.getByRole('button', { name: 'Actualizar' })
  const ub = await updateButton.boundingBox()
  assert.ok(await page.evaluate(([x, y]) => !document.elementFromPoint(x, y)?.closest('.pwa-notices'), [ub.x + ub.width / 2, ub.y + ub.height / 2]), 'el diálogo cubre el aviso')
  await updateButton.dispatchEvent('click')
  await page.getByText(/Guarda o cierra el formulario con cambios/).waitFor()
  assert.equal(await controllerVersion(page), V1, 'con un formulario editado (aunque el envío fallara) no se activa ni recarga')
  await page.getByRole('button', { name: 'Cerrar acceso del equipo de TI' }).click(); await page.locator('#staff-modal-email').waitFor({ state: 'detached' })
  // Editor en línea fuera de formulario/diálogo (patrón de las filas de catálogos y áreas, marcado con data-unsaved-edit).
  await page.evaluate(() => { const row = document.createElement('div'); row.id = 'inline-edit'; row.dataset.unsavedEdit = 'true'
    row.innerHTML = '<input aria-label="Nombre en línea">'; document.querySelector('main, #root').prepend(row) })
  await page.getByLabel('Nombre en línea').fill('Borrador sin guardar')
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByText(/Guarda o cierra el formulario con cambios/).waitFor()
  assert.equal(await controllerVersion(page), V1, 'con una edición en línea sin guardar no se activa ni recarga')
  await page.evaluate(() => document.getElementById('inline-edit').remove()) // = Guardar o Cancelar (la fila vuelve a solo lectura)
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 })
  assert.equal(await controllerVersion(page), V2)
  // Durante la activación la pestaña aún ejecutaba V1: se conserva esa caché; se eliminará cuando nadie la use.
  assert.deepEqual(await cacheVersions(page), [`ticketera-static-${V1}`, `ticketera-static-${V2}`])
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Actualización en carga nueva: el código ya es el nuevo, se activa en silencio y sin aviso', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  current = V2
  await page.reload()
  await page.getByTestId('build-version').filter({ hasText: V2 }).waitFor()
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated' && !(await navigator.serviceWorker.getRegistration()).waiting, null, { timeout: 20000 })
  // clients.claim() cambia el controlador de forma asíncrona (evento controllerchange).
  for (let i = 0; i < 40 && await controllerVersion(page) !== V2; i++) await page.waitForTimeout(250)
  assert.equal(await controllerVersion(page), V2)
  assert.equal(await page.locator('.pwa-notice.is-update').count(), 0, 'sin aviso innecesario')
  await waitCaches(page, [V2]) // ninguna pestaña usa ya V1: se elimina
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Precarga completa: todos los archivos de /assets del build quedan en caché desde la primera instalación', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page)
  const expected = (await readdir(join(OUT[V1], 'assets'), { recursive: true, withFileTypes: true }))
    .filter(e => e.isFile() && !e.name.endsWith('.map')).map(e => '/' + join(e.parentPath ?? e.path, e.name).slice(OUT[V1].length + 1).replaceAll('\\', '/')).sort()
  const cached = (await cacheInventory(page))[`ticketera-static-${V1}`].map(e => new URL(e.url).pathname)
  for (const path of expected) assert.ok(cached.includes(path), `precargado: ${path}`)
  assert.ok(expected.length > 5, 'el build tiene fragmentos diferidos')
  await ctx.close()
})

test('Tres versiones seguidas con una sola pestaña: solo queda la caché actual', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  for (const next of [V2, V3]) {
    current = next; await page.reload(); await page.getByTestId('build-version').filter({ hasText: next }).waitFor()
    for (let i = 0; i < 40 && await controllerVersion(page) !== next; i++) await page.waitForTimeout(250)
    assert.equal(await controllerVersion(page), next)
  }
  await waitCaches(page, [V3])
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Pestaña antigua abierta durante dos actualizaciones: su caché se conserva y sigue cargando vistas nuevas', async () => {
  current = V1
  const { ctx, page: a } = await context()
  await a.goto(origin + '/portal'); await swReady(a); await a.reload(); await swReady(a)
  const b = await ctx.newPage(); b.errors = []; b.on('pageerror', e => b.errors.push(e.message))
  await installVisualFixtures(b, fixture.url); await installKanbanFixtures(b, fixture.url); await installBoardFixtures(b, fixture.url, createBoardState())
  await login(b, 'superadmin@simulado.invalid') // V1, sin haber abierto Boards
  for (const next of [V2, V3]) {
    current = next; await a.reload(); await a.getByTestId('build-version').filter({ hasText: next }).waitFor()
    for (let i = 0; i < 40 && await controllerVersion(a) !== next; i++) await a.waitForTimeout(250)
    assert.equal(await controllerVersion(a), next)
  }
  await waitCaches(a, [V1, V3]) // V1: la usa la pestaña B; V2: nadie
  await b.getByRole('button', { name: /^Boards/ }).click(); await b.locator('.project-card').first().waitFor()
  assert.match(await b.getByTestId('build-version').innerText(), new RegExp(V1))
  assert.deepEqual(b.errors, [], 'la pestaña V1 carga su fragmento diferido tras dos actualizaciones')
  await ctx.close()
})

test('Pestaña que no responde (congelada) durante dos actualizaciones: no se borra ninguna caché anterior', async () => {
  current = V1
  const { ctx, page: a } = await context()
  await a.goto(origin + '/portal'); await swReady(a); await a.reload(); await swReady(a)
  // Una ventana del mismo origen que nunca contesta GET_ENTRY, como una pestaña congelada en segundo plano.
  const frozen = await ctx.newPage(); await frozen.goto(origin + '/fonts/host-grotesk-OFL.txt')
  for (const next of [V2, V3]) {
    current = next; await a.reload(); await a.getByTestId('build-version').filter({ hasText: next }).waitFor()
    for (let i = 0; i < 40 && await controllerVersion(a) !== next; i++) await a.waitForTimeout(250)
    assert.equal(await controllerVersion(a), next)
  }
  await a.waitForTimeout(1500) // activación con la espera de 1 s por pestaña
  assert.deepEqual(await cacheVersions(a), [V1, V2, V3].map(v => `ticketera-static-${v}`).sort(), 'sin respuesta de todas las pestañas no se borra nada')
  assert.deepEqual(a.errors, []); await ctx.close()
})

test('Dos builds del mismo minuto con contenido distinto: identidad y caché propias, con aviso (no activación silenciosa)', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  const before = await page.evaluate(() => caches.keys())
  current = V1B
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update())
  await page.getByRole('status').filter({ hasText: /nueva versión/ }).waitFor({ timeout: 20000 })
  await page.locator('.pwa-notice.is-update').getByRole('button', { name: 'Actualizar' }).click()
  await page.waitForFunction(async n => (await caches.keys()).length === 2, null, { timeout: 20000 })
  const after = await page.evaluate(() => caches.keys())
  assert.equal(after.filter(k => !before.includes(k)).length, 1, `caché nueva con otra identidad: ${after}`)
  assert.deepEqual(page.errors, []); await ctx.close()
})

test('Dos pestañas: la que actualiza recarga; la otra no se recarga, avisa y sigue cargando su código anterior', async () => {
  current = V1
  const { ctx, page: a } = await context()
  await a.goto(origin + '/portal'); await swReady(a); await a.reload(); await swReady(a)
  const b = await ctx.newPage(); b.errors = []; b.on('pageerror', e => b.errors.push(e.message))
  await installVisualFixtures(b, fixture.url); await installKanbanFixtures(b, fixture.url); await installBoardFixtures(b, fixture.url, createBoardState())
  await login(b, 'superadmin@simulado.invalid')
  current = V2
  for (const p of [a, b]) await p.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update())
  await a.getByRole('status').filter({ hasText: /nueva versión/ }).waitFor({ timeout: 20000 })
  await a.locator('.pwa-notice.is-update').getByRole('button', { name: 'Actualizar' }).click()
  await a.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 }).catch(async error => {
    const state = await a.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration()
      return { notice: document.querySelector('.pwa-notice')?.textContent, version: document.querySelector('[data-testid="build-version"]')?.textContent,
        active: r?.active?.state, waiting: !!r?.waiting, installing: !!r?.installing, controller: !!navigator.serviceWorker.controller } }).catch(e => String(e))
    throw new Error(`la pestaña que pulsó Actualizar no llegó a V2: ${JSON.stringify(state)} (${error.message.split('\n')[0]})`)
  })
  await b.getByRole('status').filter({ hasText: /se actualizó en otra pestaña/ }).waitFor({ timeout: 20000 })
  assert.match(await b.getByTestId('build-version').innerText(), new RegExp(V1), 'la otra pestaña no se recarga sola')
  // Fragmento diferido aún no visitado: el servidor ya publica V2, pero la caché anterior conserva el código de V1.
  await b.getByRole('button', { name: /^Boards/ }).click(); await b.locator('.project-card').first().waitFor()
  assert.deepEqual(b.errors, [], 'la pestaña con código anterior sigue funcionando')
  // Boards acaba de cargar sus datos (lecturas RPC por POST): si «Recargar» llega con una escritura aún en curso, se
  // bloquea con su motivo y se reintenta como haría la persona.
  for (let i = 0; i < 10; i++) {
    await b.locator('.pwa-notice.is-update').getByRole('button', { name: 'Recargar' }).click()
    if (await b.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 1500 }).then(() => true, () => false)) break
    assert.match(await b.locator('.pwa-notice.is-update').innerText(), /Espera a que terminen de guardarse/)
  }
  await b.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 }).catch(async error => {
    const state = await b.evaluate(() => ({ notice: document.querySelector('.pwa-notice')?.textContent, version: document.querySelector('[data-testid="build-version"]')?.textContent })).catch(e => String(e))
    throw new Error(`la pestaña B no recargó a V2: ${JSON.stringify(state)} (${error.message.split('\n')[0]})`)
  })
  assert.deepEqual(a.errors, []); await ctx.close()
})

test('Rollback de emergencia: el SW de retiro borra las cachés, se da de baja y no recarga la página', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  assert.ok((await page.evaluate(() => caches.keys())).length > 0)
  current = ROLLBACK
  await page.evaluate(async () => { try { await (await navigator.serviceWorker.getRegistration()).update() } catch {} })
  await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()) && (await caches.keys()).length === 0, null, { timeout: 20000 })
  assert.match(await page.getByTestId('build-version').innerText(), new RegExp(V1), 'no recarga ni navega la pestaña abierta')
  await page.reload(); await page.getByTestId('build-version').waitFor(); await page.waitForTimeout(800)
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0, 'la build de retiro no registra ningún SW')
  assert.deepEqual(await page.evaluate(() => caches.keys()), [])
  assert.deepEqual(page.errors, []); await ctx.close()
  // Variante: la pestaña recibe primero la build de rollback (navegación) con el SW normal aún al mando.
  current = V1
  const second = await context()
  await second.page.goto(origin + '/portal'); await swReady(second.page); await second.page.reload(); await swReady(second.page)
  current = ROLLBACK
  await second.page.reload(); await second.page.getByTestId('build-version').waitFor()
  await second.page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()) && (await caches.keys()).length === 0, null, { timeout: 20000 })
  await second.page.getByRole('button', { name: /Acceso del equipo de TI/ }).click(); await second.page.waitForTimeout(6000)
  const leftover = await second.page.evaluate(async () => ({ keys: await caches.keys(), urls: (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => r.url)))).flat(), controller: navigator.serviceWorker.controller?.scriptURL ?? null }))
  assert.deepEqual(leftover.keys, [], `ningún SW anterior vuelve a crear cachés: ${JSON.stringify(leftover)}`)
  assert.equal(await second.page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0, 'sin registros: la próxima navegación ya no tiene SW')
  assert.deepEqual(second.page.errors, []); await second.ctx.close()
  current = V1
})

test('Rollback sin poder descargar /sw.js: no se da de baja con el SW anterior al mando y reintenta al recuperar la red', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  current = ROLLBACK; failSw = true
  try {
    await page.reload(); await page.getByTestId('build-version').filter({ hasText: '202612011703' }).waitFor()
    await page.waitForTimeout(5000)
    const state = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).length, controller: !!navigator.serviceWorker.controller }))
    assert.deepEqual(state, { regs: 1, caches: 1, controller: true }, 'sin el SW de retiro no hay unregister() directo ni caché borrada bajo el SW anterior')
  } finally { failSw = false }
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()) && (await caches.keys()).length === 0, null, { timeout: 20000 })
  assert.deepEqual(page.errors, []); await ctx.close()
  current = V1
})

test('Rollback con /sw.js aún sin cambiar (update() resuelve sin el SW de retiro): no se da de baja y reintenta', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  current = ROLLBACK; swFrom = V1 // p. ej. una caché HTTP intermedia aún entrega el SW anterior
  try {
    await page.reload(); await page.getByTestId('build-version').filter({ hasText: '202612011703' }).waitFor()
    await page.waitForTimeout(12000)
    const state = await page.evaluate(async () => ({ regs: (await navigator.serviceWorker.getRegistrations()).length, caches: (await caches.keys()).length, controller: !!navigator.serviceWorker.controller }))
    assert.deepEqual(state, { regs: 1, caches: 1, controller: true }, 'con el SW anterior activo no hay unregister() ni borrado de cachés')
  } finally { swFrom = null }
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()) && (await caches.keys()).length === 0, null, { timeout: 20000 })
  assert.deepEqual(page.errors, []); await ctx.close()
  current = V1
})

test('Avisos PWA bajo los diálogos: un diálogo abierto en móvil nunca queda tapado por el aviso', async () => {
  current = V1
  const { ctx, page } = await context({ viewport: { width: 390, height: 844 } })
  await page.goto(origin + '/portal'); await swReady(page)
  await ctx.setOffline(true)
  const notice = page.locator('.pwa-notice.is-offline'); await notice.waitFor()
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  const submit = page.getByRole('button', { name: 'Ingresar al sistema' }); await submit.waitFor()
  const covered = await page.evaluate(() => {
    const n = document.querySelector('.pwa-notice.is-offline').getBoundingClientRect()
    const top = document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2)
    return !!top && !top.closest('.pwa-notices')
  })
  assert.ok(covered, 'el diálogo (o su fondo) queda por encima del aviso')
  const box = await submit.boundingBox()
  assert.ok(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('button')?.textContent?.includes('Ingresar al sistema'), [box.x + box.width / 2, box.y + box.height / 2]), 'el botón del diálogo es pulsable')
  await ctx.setOffline(false); assert.deepEqual(page.errors, []); await ctx.close()
})

test('Instalación discreta: botón nativo (Windows/Android), instrucciones en iOS y oculto en modo standalone', async () => {
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await page.getByTestId('build-version').waitFor()
  assert.equal(await page.getByTestId('pwa-install').count(), 0, 'sin evento del navegador no se muestra nada')
  await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => { window.__prompted = true }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e) })
  const install = page.getByRole('button', { name: 'Instalar Ticketera en este dispositivo' })
  await install.waitFor(); await shot(page, 'install-light-1440')
  await install.click(); await page.waitForFunction(() => window.__prompted === true)
  await page.getByTestId('pwa-install').waitFor({ state: 'detached' })
  assert.match(await page.getByTestId('build-version').innerText(), /^Versión \d{12}$/, 'el pie conserva su texto exacto')
  await ctx.close()
  // iOS (emulación: user agent de iPhone en Chromium, no Safari).
  const ios = await context({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', hasTouch: true, isMobile: true })
  await ios.page.goto(origin + '/portal')
  await ios.page.getByRole('button', { name: 'Instalar en iPhone o iPad' }).click()
  await ios.page.getByText(/Añadir a pantalla de inicio/).waitFor()
  await ios.page.getByRole('button', { name: 'Ocultar la opción de instalación' }).click()
  await ios.page.reload(); await ios.page.getByTestId('build-version').waitFor()
  assert.equal(await ios.page.getByTestId('pwa-install').count(), 0, 'ocultar se recuerda en el dispositivo')
  await ios.ctx.close()
  // Standalone (emulación).
  // Esta versión de Chromium no emula display-mode por CDP: se emula el indicador de iOS (navigator.standalone),
  // que la app también reconoce. El CSS de áreas seguras en standalone queda para dispositivos físicos.
  const sa = await context({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await sa.ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }))
  await sa.page.goto(origin + '/portal'); await sa.page.getByTestId('build-version').waitFor()
  assert.equal(await sa.page.evaluate(() => navigator.standalone), true)
  await sa.page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => {}; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e) })
  await sa.page.waitForTimeout(300)
  assert.equal(await sa.page.getByTestId('pwa-install').count(), 0, 'instalada: no ofrece instalar')
  await sa.ctx.close()
})

for (const theme of ['light', 'dark']) for (const width of [320, 390, 834, 1440]) {
  test(`[${theme} ${width}px] Avisos PWA e instalación sin desbordes ni solapes con controles`, async () => {
    const { ctx, page } = await context({ theme, viewport: { width, height: 844 }, ...(width < 834 ? { hasTouch: true, isMobile: true } : {}) })
    await page.goto(origin + '/portal'); await page.getByTestId('build-version').waitFor()
    await page.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = async () => {}; e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.dispatchEvent(e) })
    await ctx.setOffline(true); await page.getByRole('status').filter({ hasText: /Sin conexión/ }).waitFor()
    const box = await page.locator('.pwa-notice').first().boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, 'aviso dentro del ancho')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 0, `sin scroll horizontal (${overflow})`)
    const targets = await page.locator('.pwa-install-action, .pwa-install-close').evaluateAll(e => e.map(x => x.getBoundingClientRect().height))
    assert.ok(targets.every(h => h >= 43.5), `controles táctiles >= 44 px (${targets})`)
    await page.getByTestId('pwa-install').scrollIntoViewIfNeeded()
    await shot(page, `pwa-${theme}-${width}`)
    await ctx.setOffline(false); await ctx.close()
  })
}
