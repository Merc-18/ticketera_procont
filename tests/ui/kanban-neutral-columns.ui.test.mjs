// Kanban (30/11/2026): encabezados de fase con su color; cuerpo de columna neutro (#FFFFFF claro, superficie oscura
// neutra en oscuro) para que las tarjetas destaquen por sus colores personales.
// DATOS FICTICIOS: Supabase sustituido por tests/ui/fixture-server.mjs y rutas locales; sin red externa.
// KANBAN_STAGE=before guarda la referencia de los encabezados (headers-before.json) y las capturas de la base;
// el estado «after» compara los encabezados con esa referencia y comprueba los cuerpos neutros.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createServer as createViteServer } from 'vite'
import { chromium } from 'playwright-core'
import { startFixtureServer, SIMULATED_PASSWORD } from './fixture-server.mjs'
import { installVisualFixtures } from './ux-fixtures.mjs'
import { installKanbanFixtures, OWNER_FIXTURE } from './kanban-attachments-fixtures.mjs'
import { createBoardState, installBoardFixtures } from './boards-dashboard-fixtures.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const EVIDENCE = new URL('../../docs/validation/kanban-neutral-columns-20261130/', import.meta.url)
const SHOTS = process.env.KANBAN_SHOTS
const STAGE = process.env.KANBAN_STAGE ?? 'after'
const REFERENCE = new URL('headers-before.json', EVIDENCE)
const NEUTRAL = { light: 'rgb(255, 255, 255)', dark: 'rgb(15, 20, 28)' } // #FFFFFF y --p-alt oscuro (#0F141C)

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

const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) })

async function open(theme, viewport) {
  const context = await browser.newContext({ viewport, locale: 'es-PE' })
  await context.route('**/*', route => {
    const u = new URL(route.request().url())
    return ['127.0.0.1', 'localhost'].includes(u.hostname) || ['data:', 'blob:'].includes(u.protocol) ? route.continue() : route.abort()
  })
  await context.addInitScript(t => { try { localStorage.setItem('ticketera-theme', t) } catch {} }, theme)
  const page = await context.newPage()
  page.errors = []; page.on('pageerror', e => page.errors.push(e.message))
  await installVisualFixtures(page, fixture.url)
  await installKanbanFixtures(page, fixture.url)
  await installBoardFixtures(page, fixture.url, createBoardState())
  // Cuatro responsables con colores personales distintos (Índigo, Cian, Azul Procont y Grafito) y tarjetas sin responsable.
  await page.route(`${fixture.url}/rest/v1/rpc/internal_card_colors`, route => json(route, { user_id: null, assignments: OWNER_FIXTURE, colors: [] }))
  await page.goto(base + '/portal')
  await page.getByRole('button', { name: /Acceso del equipo de TI/ }).click()
  await page.fill('#staff-modal-email', 'superadmin@simulado.invalid')
  await page.fill('#staff-modal-password', SIMULATED_PASSWORD)
  await page.getByRole('button', { name: 'Ingresar al sistema' }).click()
  await page.locator('nav[aria-label="Secciones"]').waitFor()
  await page.getByRole('button', { name: /^Boards/ }).click()
  await page.locator('.project-card.has-owner').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

const columnStyles = page => page.locator('.board-column').evaluateAll(cols => cols.map(col => {
  const pick = (el, props) => Object.fromEntries(props.map(p => [p, getComputedStyle(el)[p]]))
  const header = col.querySelector('.board-column-header')
  const body = col.querySelector('.board-column-body')
  return {
    stage: col.dataset.stage,
    header: {
      ...pick(header, ['backgroundColor', 'color', 'borderBottomColor', 'paddingTop', 'paddingBottom', 'marginTop', 'height', 'fontSize']),
      title: pick(header.querySelector('.board-column-title'), ['color', 'fontSize', 'fontWeight', 'letterSpacing']),
      icon: pick(header.querySelector('.board-column-title svg'), ['color', 'width']),
      count: pick(header.querySelector('.stage-count'), ['color', 'backgroundColor', 'borderTopColor', 'height', 'fontSize']),
    },
    column: pick(col, ['borderTopColor', 'boxShadow', 'width', 'borderRadius']),
    columnBg: getComputedStyle(col).backgroundColor,
    bodyBg: getComputedStyle(body).backgroundColor,
    bodyPadding: getComputedStyle(body).padding,
  }
}))

const VIEWPORTS = [320, 390, 834, 1440]
for (const theme of ['light', 'dark']) {
  test(`[${STAGE} ${theme}] Kanban a 320/390/834/1440 px y vista completa de las ocho fases`, async () => {
    const reference = STAGE !== 'before' && existsSync(REFERENCE) ? JSON.parse(readFileSync(REFERENCE, 'utf8')) : null
    const record = {}
    for (const width of VIEWPORTS) {
      const page = await open(theme, { width, height: 900 })
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true })
        await page.screenshot({ path: `${SHOTS}/${STAGE}-${theme}-${width}.png`, animations: 'disabled' })
        // Vista del tablero: en móvil las columnas quedan bajo la barra de filtros.
        await page.locator('.kanban-scroll').evaluate(el => el.scrollIntoView({ block: 'start' }))
        await page.waitForTimeout(150)
        await page.screenshot({ path: `${SHOTS}/${STAGE}-${theme}-${width}-tablero.png`, animations: 'disabled' })
        await page.evaluate(() => window.scrollTo(0, 0))
        if (width === 1440) {
          // Fases finales (Code Review, Testing, Release, Done): el tablero se desplaza en horizontal.
          await page.locator('.kanban-scroll').evaluate(el => { el.scrollLeft = el.scrollWidth })
          await page.waitForTimeout(150)
          await page.screenshot({ path: `${SHOTS}/${STAGE}-${theme}-1440-fases-finales.png`, animations: 'disabled' })
        }
      }
      const styles = await columnStyles(page)
      assert.equal(styles.length, 8, 'ocho fases visibles en el tablero')
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert.ok(overflow <= 0, `${width}px: sin scroll horizontal de la página (${overflow}px)`)
      if (width === 1440) record[theme] = styles
      if (STAGE !== 'before') {
        // Cuerpos neutros, iguales en todas las fases y sin tinte de la fase.
        for (const s of styles) {
          assert.equal(s.columnBg, NEUTRAL[theme], `${theme} ${s.stage}: fondo de columna neutro`)
          assert.equal(s.bodyBg === 'rgba(0, 0, 0, 0)' ? s.columnBg : s.bodyBg, NEUTRAL[theme], `${theme} ${s.stage}: cuerpo neutro`)
        }
        // Encabezados, bordes, acento superior, contadores e iconos idénticos a la base.
        if (reference && width === 1440) {
          assert.deepEqual(styles.map(s => ({ stage: s.stage, header: s.header, column: s.column, bodyPadding: s.bodyPadding })),
            reference[theme].map(s => ({ stage: s.stage, header: s.header, column: s.column, bodyPadding: s.bodyPadding })), `${theme}: encabezados sin cambios`)
        }
        // Las tarjetas destacan sobre el cuerpo: tinte personal distinto del fondo y borde visible.
        const cards = await page.locator('.board-column .project-card').evaluateAll(els => els.map(el => ({
          owner: el.classList.contains('has-owner'), blocked: el.classList.contains('is-blocked'),
          bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderTopColor })))
        assert.ok(cards.some(c => c.owner), 'hay tarjetas con color personal')
        for (const c of cards.filter(c => c.owner && !c.blocked)) assert.notEqual(c.bg, NEUTRAL[theme], 'el tinte personal se distingue del cuerpo')
        for (const c of cards) assert.notEqual(c.border, NEUTRAL[theme], 'borde de tarjeta visible sobre el cuerpo')
      }
      assert.deepEqual(page.errors, [])
      await page.context().close()
    }
    if (STAGE === 'before') {
      mkdirSync(EVIDENCE, { recursive: true })
      const all = existsSync(REFERENCE) ? JSON.parse(readFileSync(REFERENCE, 'utf8')) : {}
      writeFileSync(REFERENCE, JSON.stringify({ ...all, ...record }, null, 2) + '\n')
    }
  })
}
