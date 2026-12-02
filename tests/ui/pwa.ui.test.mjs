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
const OUT = Object.fromEntries([V1, V2, V3, ROLLBACK].map(v => [v, join(ROOT, '.pwa-test-dist', v)]))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.txt': 'text/plain' }
let fixture, server, origin, browser, current = V1

before(async () => {
  fixture = await startFixtureServer()
  Object.assign(process.env, { VITE_SUPABASE_URL: fixture.url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_simulada_solo_pruebas', VITE_CLIENT_PORTAL_MOCK: '0', VITE_CLIENT_LOGIN_ENABLED: '1' })
  for (const v of [V1, V2, V3, ROLLBACK]) {
    process.env.TICKETERA_BUILD_VERSION = v === ROLLBACK ? '202612011703' : v
    if (v === ROLLBACK) process.env.TICKETERA_PWA_ROLLBACK = '1'
    await build({ root: ROOT, logLevel: 'error', mode: 'production', build: { outDir: OUT[v], emptyOutDir: true } })
  }
  delete process.env.TICKETERA_BUILD_VERSION; delete process.env.TICKETERA_PWA_ROLLBACK
  // Servidor estático con la misma política que Vercel: archivo si existe; si no, index.html (SPA).
  server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let file = join(OUT[current], path)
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
async function cacheInventory(page) {
  return page.evaluate(async () => {
    const out = {}
    for (const name of await caches.keys()) {
      const cache = await caches.open(name); out[name] = []
      for (const req of await cache.keys()) { const res = await cache.match(req); out[name].push({ url: req.url, body: (await res.clone().text()).slice(0, 200000) }) }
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
    for (const secret of [fixture.url, session.access_token, session.refresh_token, 'superadmin@simulado.invalid', kanbanProjects[0].title])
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
  // Formulario con cambios sin guardar (acceso del equipo): tampoco se recarga hasta guardarlo o cerrarlo.
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  await page.fill('#staff-modal-email', 'persona@simulado.invalid')
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByText(/Guarda o cierra el formulario con cambios/).waitFor()
  assert.equal(await controllerVersion(page), V1, 'con un formulario editado no se activa ni recarga')
  await page.getByRole('button', { name: 'Cerrar acceso del equipo de TI' }).click(); await page.locator('#staff-modal-email').waitFor({ state: 'detached' })
  await notice.getByRole('button', { name: 'Actualizar' }).click()
  await page.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 })
  assert.equal(await controllerVersion(page), V2)
  assert.deepEqual((await page.evaluate(() => caches.keys())).sort(), [`ticketera-static-${V1}`, `ticketera-static-${V2}`],
    'se conserva solo la caché inmediatamente anterior (para pestañas aún abiertas con ese código)')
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
  await page.waitForFunction(async () => (await caches.keys()).sort().join() === 'ticketera-static-202612011700,ticketera-static-202612011701', null, { timeout: 10000 })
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

test('Tres versiones: solo se conservan la actual y la inmediatamente anterior', async () => {
  current = V1
  const { ctx, page } = await context()
  await page.goto(origin + '/portal'); await swReady(page); await page.reload(); await swReady(page)
  for (const next of [V2, V3]) {
    current = next; await page.reload(); await page.getByTestId('build-version').filter({ hasText: next }).waitFor()
    for (let i = 0; i < 40 && await controllerVersion(page) !== next; i++) await page.waitForTimeout(250)
    assert.equal(await controllerVersion(page), next)
  }
  await page.waitForFunction(async () => (await caches.keys()).sort().join() === 'ticketera-static-202612011701,ticketera-static-202612011702', null, { timeout: 10000 })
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
  await a.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 })
  await b.getByRole('status').filter({ hasText: /se actualizó en otra pestaña/ }).waitFor({ timeout: 20000 })
  assert.match(await b.getByTestId('build-version').innerText(), new RegExp(V1), 'la otra pestaña no se recarga sola')
  // Fragmento diferido aún no visitado: el servidor ya publica V2, pero la caché anterior conserva el código de V1.
  await b.getByRole('button', { name: /^Boards/ }).click(); await b.locator('.project-card').first().waitFor()
  assert.deepEqual(b.errors, [], 'la pestaña con código anterior sigue funcionando')
  await b.locator('.pwa-notice.is-update').getByRole('button', { name: 'Recargar' }).click()
  await b.getByTestId('build-version').filter({ hasText: V2 }).waitFor({ timeout: 20000 })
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
  current = V1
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
