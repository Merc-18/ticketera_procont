// Equipo › Proyectos (30/11/2026): administración plana de proyectos sin administración visible de portafolios.
// «Gestión» es el contenedor técnico interno autorizado para crear proyectos nuevos; nunca se muestra.
// DATOS FICTICIOS: Supabase sustituido por tests/ui/fixture-server.mjs y rutas locales; sin red externa.
// PROJECTS_STAGE=before solo toma capturas sobre la base (la pestaña se llamaba «Portafolios y proyectos»).
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { createServer as createViteServer } from 'vite'
import { chromium } from 'playwright-core'
import { startFixtureServer, SIMULATED_PASSWORD } from './fixture-server.mjs'
import { installVisualFixtures } from './ux-fixtures.mjs'
import { installKanbanFixtures, kanbanProjects, OWNER_FIXTURE } from './kanban-attachments-fixtures.mjs'
import { createBoardState, installBoardFixtures } from './boards-dashboard-fixtures.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SHOTS = process.env.PROJECTS_SHOTS
const STAGE = process.env.PROJECTS_STAGE ?? 'after'
const TAB = STAGE === 'before' ? 'Portafolios y proyectos' : 'Proyectos'
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// Tres portafolios técnicos: Gestión (contenedor), uno histórico activo y otro histórico inactivo.
const GESTION = uid(9001), OPS = uid(9002), LEGACY = uid(9003)
const BENEF = uid(9101), MESA = uid(9102), MIGRA = uid(9103), LONG = uid(9104)
const basePortfolios = () => [
  { id: GESTION, name: 'Gestión', description: null, is_active: true, sort_order: 1 },
  { id: OPS, name: 'Operaciones', description: 'Portafolio histórico', is_active: true, sort_order: 2 },
  { id: LEGACY, name: 'Legado 2024', description: null, is_active: false, sort_order: 3 },
]
const baseInitiatives = () => [
  { id: BENEF, portfolio_id: GESTION, name: 'Beneficiarios finales', description: 'Registro y validación de beneficiarios finales ante SUNAT.', is_active: true, sort_order: 1 },
  { id: MESA, portfolio_id: OPS, name: 'Mesa de ayuda', description: null, is_active: true, sort_order: 1 },
  { id: MIGRA, portfolio_id: LEGACY, name: 'Migración del sistema contable anterior', description: 'Proyecto cerrado; se conserva para consulta.', is_active: false, sort_order: 1 },
  { id: LONG, portfolio_id: OPS, name: 'Integración de comprobantes electrónicos con proveedores externos y conciliación automática mensual', description: null, is_active: true, sort_order: 2 },
]
const ticket = (n, title, portfolio_id, initiative_id, status = 'active', priority = 'medium') =>
  ({ id: uid(9200 + n), title, project_number: `INT26-${String(800 + n).padStart(4, '0')}`, status, priority, portfolio_id, initiative_id })
const TICKETS = [
  ticket(1, 'Alta de beneficiarios del grupo Quipu', GESTION, BENEF, 'active', 'high'),
  ticket(2, 'Validar declaración BF 2026', GESTION, BENEF, 'completed'),
  ticket(3, 'Atención de incidencias de acceso', OPS, MESA),
  ticket(4, 'Conciliar saldos migrados', LEGACY, MIGRA, 'archived', 'low'),
  ticket(5, 'Ticket histórico clasificado sin proyecto', OPS, null, 'active', 'urgent'),
  ticket(6, 'Ticket independiente sin clasificación', null, null),
]

let fixture, vite, browser, base
before(async () => {
  fixture = await startFixtureServer()
  const settings = { VITE_SUPABASE_URL: fixture.url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_simulada_solo_pruebas', VITE_CLIENT_PORTAL_MOCK: '0', VITE_CLIENT_LOGIN_ENABLED: '1' }
  Object.assign(process.env, settings)
  vite = await createViteServer({ root: ROOT, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
  await vite.listen()
  base = `http://127.0.0.1:${vite.httpServer.address().port}`
  for (const name of Object.keys(settings)) delete process.env[name]
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined })
})
after(async () => { await browser?.close(); await vite?.close(); await fixture?.close() })

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range', 'Content-Range': `0-${Math.max(0, (Array.isArray(body) ? body.length : 1) - 1)}/${Array.isArray(body) ? body.length : 1}` },
  body: JSON.stringify(body) })

/**
 * Sesión interna con un catálogo mutable. save_portfolio_initiative aplica las mismas reglas que la RPC real:
 * alta solo en portafolio activo, sin cambio de padre en edición y nombre único por portafolio.
 */
async function open({ email = 'superadmin@simulado.invalid', theme = 'light', viewport = { width: 1440, height: 900 }, portfolios = basePortfolios(), initiatives = baseInitiatives(), catalogError = false } = {}) {
  const context = await browser.newContext({ viewport, locale: 'es-PE' })
  await context.route('**/*', route => {
    const u = new URL(route.request().url())
    return ['127.0.0.1', 'localhost'].includes(u.hostname) || ['data:', 'blob:'].includes(u.protocol) ? route.continue() : route.abort()
  })
  await context.addInitScript(t => { try { localStorage.setItem('ticketera-theme', t) } catch {} }, theme)
  const page = await context.newPage()
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message))
  page.rpc = []; page.catalog = { portfolios, initiatives }
  await installVisualFixtures(page, fixture.url)
  await installKanbanFixtures(page, fixture.url)
  await installBoardFixtures(page, fixture.url, createBoardState())
  await page.route(`${fixture.url}/rest/v1/portfolios?**`, route => catalogError
    ? json(route, { message: 'permission denied for table portfolios', code: '42501' }, 403) : json(route, page.catalog.portfolios))
  await page.route(`${fixture.url}/rest/v1/portfolio_initiatives?**`, route => json(route, page.catalog.initiatives))
  await page.route(`${fixture.url}/rest/v1/rpc/internal_card_colors`, route => json(route, { user_id: null, assignments: OWNER_FIXTURE, colors: [] }))
  // Tickets del panel de Equipo (select propio); el resto de consultas de projects sigue en las fixtures del tablero.
  await page.route(`${fixture.url}/rest/v1/projects?**`, route => {
    const select = new URL(route.request().url()).searchParams.get('select') ?? ''
    return select.includes('initiative_id') && select.startsWith('id,title,project_number,status,priority') ? json(route, TICKETS) : route.fallback()
  })
  for (const name of ['save_portfolio', 'save_portfolio_initiative', 'set_project_portfolio']) {
    await page.route(`${fixture.url}/rest/v1/rpc/${name}`, route => {
      const args = route.request().postDataJSON(); page.rpc.push({ name, args })
      if (name !== 'save_portfolio_initiative') return json(route, { message: 'no permitido en esta prueba', code: '42501' }, 400)
      const p = args.p_payload, list = page.catalog.initiatives
      if (!p.id) {
        if (!page.catalog.portfolios.some(x => x.id === p.portfolio_id && x.is_active)) return json(route, { message: 'Portafolio activo requerido', code: '22023' }, 400)
        if (list.some(i => i.portfolio_id === p.portfolio_id && i.name === p.name.trim())) return json(route, { message: 'Ya existe una iniciativa con ese nombre en el portafolio', code: '23505' }, 409)
        const row = { id: uid(9500 + list.length), portfolio_id: p.portfolio_id, name: p.name.trim(), description: p.description ?? null, is_active: p.is_active ?? true, sort_order: 0 }
        list.push(row); return json(route, row)
      }
      const row = list.find(i => i.id === p.id && (!p.portfolio_id || i.portfolio_id === p.portfolio_id))
      if (!row) return json(route, { message: 'Iniciativa no encontrada en ese portafolio', code: '22023' }, 400)
      Object.assign(row, { name: p.name.trim(), description: p.description ?? null, ...(p.is_active === undefined ? {} : { is_active: p.is_active }) })
      return json(route, row)
    })
  }
  await page.goto(base + '/portal')
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  await page.fill('#staff-modal-email', email)
  await page.fill('#staff-modal-password', SIMULATED_PASSWORD)
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click()
  await page.locator('nav[aria-label="Secciones"]').waitFor()
  await page.getByRole('button', { name: /^Equipo/ }).click()
  await page.getByRole('tab', { name: TAB, exact: true }).click()
  return page
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${SHOTS}/${STAGE}-${name}.png`, fullPage: true, animations: 'disabled' })
}
const panel = page => page.locator(STAGE === 'before' ? '.portfolio-panel' : '.projects-panel')
const rowOf = (page, name) => panel(page).locator('.project-row').filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`) }) })

// ─────────────────────────────── CAPTURAS ───────────────────────────────
for (const theme of ['light', 'dark']) for (const width of [320, 390, 834, 1440]) {
  test(`[${STAGE} ${theme} ${width}px] Equipo › ${TAB}: captura y geometría`, async () => {
    const page = await open({ theme, viewport: { width, height: 900 } })
    await panel(page).getByText('Beneficiarios finales').first().waitFor()
    await panel(page).getByRole('button', { name: /^Beneficiarios finales/ }).first().click()
    await page.waitForTimeout(250)
    await shot(page, `equipo-${theme}-${width}`)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 0, `sin scroll horizontal (${overflow}px)`)
    assert.deepEqual(page.errors, [])
    await page.context().close()
  })
}

if (STAGE !== 'before') {
  // ─────────────────────────────── SIN PORTAFOLIOS VISIBLES ───────────────────────────────
  test('La pestaña Proyectos no presenta ninguna administración ni nombre de portafolio', async () => {
    const page = await open()
    const p = panel(page)
    await p.getByRole('heading', { name: 'Proyectos', exact: true }).waitFor()
    await p.getByText('Administra los proyectos y consulta los tickets asociados').waitFor()
    await p.getByRole('button', { name: 'Nuevo proyecto', exact: true }).waitFor()
    const tabs = await page.getByRole('tab').allInnerTexts()
    assert.deepEqual(tabs.map(t => t.trim()), ['Usuarios', 'Carga de trabajo', 'Proyectos', 'Papelera', 'Catálogos'])
    const main = await page.locator('main').innerText()
    assert.doesNotMatch(main, /portafolio/i, 'ni la pestaña, ni el subtítulo, ni el panel mencionan portafolios')
    for (const name of ['Gestión', 'Operaciones', 'Legado 2024']) assert.ok(!main.includes(name), `no muestra el portafolio técnico «${name}»`)
    assert.ok(!main.includes('→'), 'sin «Portafolio → Proyecto»')
    assert.equal(await page.getByRole('button', { name: /Nuevo portafolio|Nuevo proyecto en/ }).count(), 0)
    assert.equal(await p.locator('.initiative-list, .portfolio-list').count(), 0, 'sin agrupaciones por portafolio')
    // Lista plana: los cuatro proyectos de tres portafolios distintos, activos primero y luego por nombre.
    const names = await p.locator('.project-row .project-name').allInnerTexts()
    assert.deepEqual(names, ['Beneficiarios finales', 'Integración de comprobantes electrónicos con proveedores externos y conciliación automática mensual', 'Mesa de ayuda', 'Migración del sistema contable anterior'])
    assert.equal(await p.locator('.project-list').count(), 1, 'una sola lista')
    // Estado, descripción y conteo.
    await assert.doesNotReject(rowOf(page, 'Beneficiarios finales').getByText('Activo', { exact: true }).waitFor())
    await assert.doesNotReject(rowOf(page, 'Migración').getByText('Inactivo', { exact: true }).waitFor())
    assert.match(await rowOf(page, 'Beneficiarios finales').innerText(), /Registro y validación de beneficiarios finales/)
    assert.match(await rowOf(page, 'Beneficiarios finales').innerText(), /2 tickets/)
    assert.match(await rowOf(page, 'Mesa de ayuda').innerText(), /1 ticket\b/)
    assert.match(await rowOf(page, 'Integración').innerText(), /0 tickets/)
    assert.ok((await rowOf(page, 'Migración').getAttribute('class')).includes('is-inactive'))
    assert.deepEqual(page.errors, [])
    await page.context().close()
  })

  test('Tickets asociados y «Tickets sin proyecto» (con y sin portafolio histórico) consultables', async () => {
    const page = await open()
    const p = panel(page)
    await p.getByRole('button', { name: /^Beneficiarios finales/ }).click()
    const list = p.getByRole('list', { name: 'Tickets de Beneficiarios finales' })
    assert.deepEqual((await list.locator('.project-ticket-title').allInnerTexts()), ['Alta de beneficiarios del grupo Quipu', 'Validar declaración BF 2026'])
    assert.match(await list.innerText(), /Completado/)
    await p.getByRole('button', { name: /^Migración/ }).click()
    assert.match(await p.getByRole('list', { name: 'Tickets de Migración del sistema contable anterior' }).innerText(), /Conciliar saldos migrados[\s\S]*Archivado/)
    await p.getByRole('button', { name: /^Integración/ }).click()
    await p.getByText('Aún no hay tickets en este proyecto.').waitFor()
    const orphans = p.getByRole('button', { name: /^Tickets sin proyecto/ })
    assert.match(await orphans.innerText(), /2 tickets/)
    await orphans.click()
    const rows = await p.getByRole('list', { name: 'Tickets sin proyecto' }).locator('.project-ticket-title').allInnerTexts()
    assert.deepEqual(rows.sort(), ['Ticket histórico clasificado sin proyecto', 'Ticket independiente sin clasificación'])
    assert.doesNotMatch(await page.locator('main').innerText(), /portafolio|Operaciones|Gestión|Legado 2024/i)
    assert.equal(page.rpc.length, 0, 'consultar no escribe')
    await page.context().close()
  })

  test('Búsqueda de proyectos por nombre y descripción, sin resultados y restablecer', async () => {
    const page = await open()
    const p = panel(page)
    const search = p.getByRole('searchbox', { name: 'Buscar proyectos' })
    await search.fill('sunat')
    assert.deepEqual(await p.locator('.project-row .project-name').allInnerTexts(), ['Beneficiarios finales'])
    await search.fill('gestión')
    assert.equal(await p.locator('.project-row').count(), 0, 'no busca por el contenedor técnico')
    await p.getByText('Ningún proyecto coincide con «gestión».').waitFor()
    await search.fill('')
    assert.equal(await p.locator('.project-row').count(), 4)
    await page.context().close()
  })

  // ─────────────────────────────── CREAR / EDITAR / ACTIVAR ───────────────────────────────
  for (const email of ['superadmin@simulado.invalid', 'admin@simulado.invalid']) {
    test(`${email.split('@')[0]}: crea un proyecto bajo Gestión sin mostrar ni pedir el contenedor`, async () => {
      const page = await open({ email })
      const p = panel(page)
      await p.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click()
      const form = p.getByRole('form', { name: 'Nuevo proyecto' })
      assert.doesNotMatch(await form.innerText(), /portafolio|Gestión/i)
      assert.equal(await form.locator('select').count(), 0, 'sin selector de contenedor')
      await shot(page, 'crear-formulario')
      await form.getByLabel('Nombre del proyecto').fill('  Facturación electrónica 2027  ')
      await form.getByLabel(/Descripción/).fill('Nueva versión del emisor')
      await form.getByRole('button', { name: 'Crear proyecto' }).click()
      await page.getByText('Proyecto creado').waitFor()
      const calls = page.rpc.filter(r => r.name === 'save_portfolio_initiative')
      assert.deepEqual(calls.map(c => c.args), [{ p_payload: { portfolio_id: GESTION, name: 'Facturación electrónica 2027', description: 'Nueva versión del emisor' } }])
      assert.equal(page.rpc.filter(r => r.name !== 'save_portfolio_initiative').length, 0, 'ninguna operación sobre portafolios')
      await rowOf(page, 'Facturación electrónica 2027').waitFor()
      assert.match(await rowOf(page, 'Facturación electrónica 2027').innerText(), /Activo[\s\S]*0 tickets/)
      assert.equal(page.catalog.portfolios.length, 3, 'no se crean portafolios')
      await page.context().close()
    })
  }

  test('Editar un proyecto de Gestión y uno histórico conserva su portfolio_id original', async () => {
    const page = await open()
    const p = panel(page)
    await rowOf(page, 'Beneficiarios finales').getByRole('button', { name: 'Editar Beneficiarios finales' }).click()
    let form = p.getByRole('form', { name: 'Editar proyecto' })
    await form.getByLabel('Nombre del proyecto').fill('Beneficiarios finales 2026')
    await shot(page, 'editar-formulario')
    await form.getByRole('button', { name: 'Guardar cambios' }).click()
    await page.getByText('Proyecto actualizado').waitFor()
    await rowOf(page, 'Mesa de ayuda').getByRole('button', { name: 'Editar Mesa de ayuda' }).click()
    form = p.getByRole('form', { name: 'Editar proyecto' })
    assert.equal(await form.getByLabel('Nombre del proyecto').inputValue(), 'Mesa de ayuda')
    await form.getByLabel(/Descripción/).fill('Soporte de primer nivel')
    await form.getByRole('button', { name: 'Guardar cambios' }).click()
    for (let i = 0; i < 50 && page.rpc.length < 2; i++) await page.waitForTimeout(100)
    await rowOf(page, 'Mesa de ayuda').locator('.project-desc', { hasText: 'Soporte de primer nivel' }).waitFor()
    assert.deepEqual(page.rpc.map(r => r.args.p_payload), [
      { id: BENEF, portfolio_id: GESTION, name: 'Beneficiarios finales 2026', description: 'Registro y validación de beneficiarios finales ante SUNAT.' },
      { id: MESA, portfolio_id: OPS, name: 'Mesa de ayuda', description: 'Soporte de primer nivel' },
    ])
    assert.equal(page.catalog.initiatives.find(i => i.id === MESA).portfolio_id, OPS, 'el proyecto histórico no se mueve a Gestión')
    assert.match(await rowOf(page, 'Mesa de ayuda').innerText(), /Soporte de primer nivel/)
    // Cancelar no escribe.
    await rowOf(page, 'Mesa de ayuda').getByRole('button', { name: 'Editar Mesa de ayuda' }).click()
    await p.getByRole('form', { name: 'Editar proyecto' }).getByRole('button', { name: 'Cancelar' }).click()
    assert.equal(page.rpc.length, 2)
    await page.context().close()
  })

  test('Activar y desactivar proyectos de distintos portafolios conservando su padre', async () => {
    const page = await open()
    await rowOf(page, 'Mesa de ayuda').getByRole('button', { name: 'Desactivar Mesa de ayuda' }).click()
    await page.getByText('Proyecto desactivado').waitFor()
    await rowOf(page, 'Migración').getByRole('button', { name: 'Activar Migración del sistema contable anterior' }).click()
    await page.getByText('Proyecto activado').waitFor()
    assert.deepEqual(page.rpc.map(r => r.args.p_payload), [
      { id: MESA, portfolio_id: OPS, name: 'Mesa de ayuda', description: null, is_active: false },
      { id: MIGRA, portfolio_id: LEGACY, name: 'Migración del sistema contable anterior', description: 'Proyecto cerrado; se conserva para consulta.', is_active: true },
    ])
    assert.match(await rowOf(page, 'Mesa de ayuda').innerText(), /Inactivo/)
    assert.match(await rowOf(page, 'Migración').innerText(), /Activo/)
    assert.ok(page.rpc.every(r => r.name === 'save_portfolio_initiative'))
    await page.context().close()
  })

  test('Nombre duplicado: se bloquea en cliente aunque exista en otro portafolio y el error del servidor no menciona portafolios', async () => {
    const page = await open()
    const p = panel(page)
    await p.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click()
    const form = p.getByRole('form', { name: 'Nuevo proyecto' })
    await form.getByLabel('Nombre del proyecto').fill('mesa de AYUDA')
    await form.getByText('Ya existe un proyecto con ese nombre.').waitFor()
    assert.equal(await form.getByRole('button', { name: 'Crear proyecto' }).isDisabled(), true)
    assert.equal(page.rpc.length, 0)
    await page.context().close()
  })

  // ─────────────────────────────── CONTENEDOR AUSENTE / DUPLICADO / CATÁLOGO ───────────────────────────────
  const blocked = [
    ['Gestión ausente', () => basePortfolios().filter(p => p.id !== GESTION), /no hay un contenedor interno disponible/],
    ['Gestión inactivo', () => basePortfolios().map(p => p.id === GESTION ? { ...p, is_active: false } : p), /no hay un contenedor interno disponible/],
    ['Gestión duplicado', () => [...basePortfolios(), { id: uid(9004), name: 'Gestión', description: null, is_active: true, sort_order: 9 }], /hay más de un contenedor interno/],
  ]
  for (const [label, portfolios, message] of blocked) {
    test(`${label}: bloquea la creación con un error claro y no crea portafolios`, async () => {
      const page = await open({ portfolios: portfolios() })
      const p = panel(page)
      await p.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click()
      const alert = p.getByRole('alert')
      await alert.waitFor()
      assert.match(await alert.innerText(), message)
      assert.doesNotMatch(await alert.innerText(), /Gestión|portafolio/i)
      assert.equal(await p.getByRole('form', { name: 'Nuevo proyecto' }).count(), 0, 'no abre el formulario')
      if (label === 'Gestión duplicado') await shot(page, 'error-contenedor')
      // La edición de proyectos existentes sigue disponible.
      await rowOf(page, 'Mesa de ayuda').getByRole('button', { name: 'Desactivar Mesa de ayuda' }).click()
      await page.getByText('Proyecto desactivado').waitFor()
      assert.deepEqual(page.rpc.map(r => r.name), ['save_portfolio_initiative'])
      assert.equal(page.rpc[0].args.p_payload.portfolio_id, OPS)
      await page.context().close()
    })
  }

  test('Error de catálogo: muestra el error y no permite crear', async () => {
    const page = await open({ catalogError: true })
    const p = panel(page)
    await p.getByRole('alert').first().waitFor()
    assert.match(await p.getByRole('alert').first().innerText(), /No se pudo cargar el catálogo de proyectos/)
    assert.doesNotMatch(await page.locator('main').innerText(), /portafolio/i)
    assert.equal(await p.getByRole('button', { name: 'Nuevo proyecto', exact: true }).isDisabled(), true)
    assert.equal(page.rpc.length, 0)
    await page.context().close()
  })

  // ─────────────────────────────── ROLES ───────────────────────────────
  for (const email of ['developer@simulado.invalid', 'viewer@simulado.invalid']) {
    test(`${email.split('@')[0]}: consulta proyectos y tickets en solo lectura`, async () => {
      const page = await open({ email })
      const p = panel(page)
      await rowOf(page, 'Mesa de ayuda').waitFor()
      assert.equal(await p.locator('.project-row').count(), 4)
      assert.equal(await page.getByRole('button', { name: /Nuevo proyecto|Editar|Desactivar|Activar/ }).count(), 0, 'sin acciones de gestión')
      await p.getByText('Solo lectura para tu rol.').waitFor()
      await p.getByRole('button', { name: /^Mesa de ayuda/ }).click()
      await p.getByRole('list', { name: 'Tickets de Mesa de ayuda' }).waitFor()
      assert.doesNotMatch(await page.locator('main').innerText(), /portafolio/i)
      assert.equal(page.rpc.length, 0)
      await page.context().close()
    })
  }
}
