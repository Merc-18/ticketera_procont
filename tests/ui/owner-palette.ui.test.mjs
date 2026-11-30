// Paleta de colores personales (30/11/2026): diez colores claramente distintos, sin amarillo, rojo ni verde.
// Se conservan los 10 identificadores ofrecidos (M17/M18 en el servidor); solo cambia su correspondencia visual.
// DATOS FICTICIOS: Supabase sustituido por tests/ui/fixture-server.mjs y rutas locales; sin red externa.
// OWNER_STAGE=before solo toma capturas sobre la base.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { createServer as createViteServer } from 'vite'
import { chromium } from 'playwright-core'
import { startFixtureServer, SIMULATED_PASSWORD, STAFF } from './fixture-server.mjs'
import { installVisualFixtures } from './ux-fixtures.mjs'
import { installKanbanFixtures, OWNER_FIXTURE } from './kanban-attachments-fixtures.mjs'
import { createBoardState, installBoardFixtures } from './boards-dashboard-fixtures.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SHOTS = process.env.OWNER_SHOTS
const STAGE = process.env.OWNER_STAGE ?? 'after'
const PALETTE = ['azul', 'celeste', 'celeste-oscuro', 'pizarra-acero', 'dorado', 'dorado-claro', 'ambar', 'ambar-bronce', 'grafito', 'pizarra']
// [id, etiqueta, claro, oscuro, tinta claro, tinta oscuro]
const EXPECTED = [
  ['azul', 'Azul Procont', '#1e3a8a', '#4f8df7'], ['celeste', 'Celeste', '#38bdf8', '#74bdf9'], ['celeste-oscuro', 'Cian', '#0891b2', '#22d3ee'],
  ['pizarra-acero', 'Azul petróleo', '#155e75', '#2a8ba8'], ['dorado', 'Índigo', '#4f46e5', '#6b5cf0'], ['dorado-claro', 'Violeta', '#9b6bf2', '#b69cfb'],
  ['ambar', 'Púrpura', '#a21caf', '#e879f9'], ['ambar-bronce', 'Fucsia', '#db2777', '#f472b6'], ['grafito', 'Grafito', '#475569', '#cbd5e1'], ['pizarra', 'Pizarra', '#94a3b8', '#64748b'],
]
const rgb = hex => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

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

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) })

async function open({ theme, viewport = { width: 1440, height: 900 } }) {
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
  // Cuatro responsables reales del tablero con colores vecinos de la paleta; el superadmin tiene Azul Procont.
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

async function shot(target, page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await target.screenshot({ path: `${SHOTS}/${STAGE}-${name}.png`, animations: 'disabled' })
}

/**
 * Banco de comparación: clona una tarjeta real del Kanban diez veces (mismo marcado y CSS de producción) y asigna a cada
 * copia uno de los diez colores ofrecidos, en tarjeta y avatar. Así se inspeccionan todos juntos, como en un tablero lleno.
 */
async function buildBench(page) {
  return page.evaluate(palette => {
    const source = document.querySelector('.board-column .project-card.has-owner')
    const bench = document.createElement('section')
    bench.id = 'owner-bench'
    bench.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:auto;padding:24px;background:var(--p-bg);display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:16px;align-content:start'
    for (const id of palette) {
      const card = source.cloneNode(true)
      const recolor = el => { el.className = el.className.replace(/\bowner-(?!avatar\b|ring\b|swatch\b|none\b)[a-z-]+/g, `owner-${id}`) }
      recolor(card); card.querySelectorAll('[class*="owner-"]').forEach(recolor)
      card.classList.add(`owner-${id}`, 'has-owner')
      card.removeAttribute('draggable'); card.style.transform = 'none'
      const title = card.querySelector('.card-title, h3, h4, b') ?? card.firstElementChild
      if (title) title.textContent = `Tarjeta asignada · ${id}`
      bench.append(card)
    }
    document.body.append(bench)
    return palette.length
  }, PALETTE)
}

for (const theme of ['light', 'dark']) {
  test(`[${STAGE} ${theme}] Selector, Kanban real y banco de diez tarjetas`, async () => {
    const page = await open({ theme })
    await shot(page, page, `kanban-${theme}`)
    await page.getByRole('button', { name: 'Mi color de tarjeta' }).click()
    const panel = page.getByRole('dialog', { name: 'Mi color de tarjeta' })
    await panel.waitFor()
    await shot(panel, page, `selector-${theme}`)
    const swatches = await panel.locator('.owner-option .owner-swatch').evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor))
    assert.equal(swatches.length, 10, 'diez opciones')
    assert.equal(new Set(swatches).size, 10, 'diez colores distintos')
    if (STAGE !== 'before') {
      const labels = (await panel.locator('.owner-option').allInnerTexts()).map(t => t.replace(/\s*\(asignado a otro miembro\)/, '').trim())
      assert.deepEqual(labels, EXPECTED.map(e => e[1]), 'orden y nombres de la paleta')
      for (const [id, , light, dark] of EXPECTED)
        assert.equal(await panel.locator(`.owner-swatch.owner-${id}`).first().evaluate(el => getComputedStyle(el).backgroundColor), rgb(theme === 'light' ? light : dark), `${theme}: ${id}`)
    }
    await page.keyboard.press('Escape')
    assert.equal(await buildBench(page), 10)
    const bench = page.locator('#owner-bench')
    await shot(bench, page, `banco-${theme}`)
    // Tinte, franja e iniciales: diez fondos distintos y tinta del avatar con contraste ≥ 4,5:1 (texto pequeño).
    const cards = await bench.locator('.project-card').evaluateAll(els => els.map(el => {
      const avatar = el.querySelector('.owner-avatar')
      const cs = avatar && getComputedStyle(avatar)
      return { bg: getComputedStyle(el).backgroundColor, avatarBg: cs?.backgroundColor ?? null, ink: cs?.color ?? null }
    }))
    assert.equal(new Set(cards.map(c => c.bg)).size, 10, 'diez tintes de fondo distintos')
    if (STAGE !== 'before') {
      const L = c => { const [r, g, b] = c.match(/\d+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      for (const c of cards.filter(c => c.avatarBg)) {
        const [a, b] = [L(c.avatarBg), L(c.ink)]
        assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, `iniciales legibles sobre ${c.avatarBg}`)
      }
    }
    assert.deepEqual(page.errors, [])
    await page.context().close()
  })
}
