import { installCardOperationFixtures } from './card-operation-fixtures.mjs'
// Chromium/React reales; Auth/REST locales ficticios; toda red externa bloqueada.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { startFixtureServer, SIMULATED_PASSWORD, STAFF } from './fixture-server.mjs'
import { installVisualFixtures } from './ux-fixtures.mjs'
import { kanbanProjects, OWNER_FIXTURE } from './kanban-attachments-fixtures.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const STAGE = process.env.CARDS_STAGE ?? 'after'
const EVIDENCE = process.env.CARDS_EVIDENCE
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const system = { id: id(9801), name: 'Quipu · Gestión contable y tributaria para empresas del estudio', requires_subproject: true, is_active: true, sort_order: 1 }
const otherSystem = { id: id(9810), name: 'QuipuFac · Facturación electrónica', is_active: true, sort_order: 2 }
const subsystem = { id: id(9802), system_id: system.id, name: 'Escritorio · Reportes consolidados de múltiples establecimientos', is_active: true }
const secondSubsystem = { id: id(9813), system_id: system.id, name: 'Impuestos · Cierre tributario', is_active: true }
const portfolio = { id: id(9803), name: 'Gestión corporativa · Portafolio conservado exclusivamente en detalle y administración', is_active: true, sort_order: 1 }
const initiative = { id: id(9804), portfolio_id: portfolio.id, name: 'Beneficiarios finales · Identificación y verificación de estructuras empresariales', is_active: true, sort_order: 1 }
const otherPortfolio = { id: id(9811), name: 'Operaciones', is_active: true, sort_order: 2 }
const emptyInitiative = { id: id(9812), portfolio_id: otherPortfolio.id, name: 'Cierre de operaciones', is_active: true, sort_order: 2 }
const studios = [{ id: id(177), name: 'Estudio Central', is_active: true }, { id: id(178), name: 'Estudio Norte', is_active: true }]
STAFF['developer@simulado.invalid'].full_name = 'Ana María Fernández de los Andes · Desarrollo y operaciones'
STAFF['admin@simulado.invalid'].full_name = 'Marco Tupa · Administración y seguimiento de Features'
const rows = kanbanProjects.slice(0, 4).map((p, i) => ({
  ...structuredClone(p),
  title: ['Consulta de beneficiarios finales y documentación completa de estructuras empresariales con múltiples establecimientos relacionados', 'Consulta de beneficiarios.', 'Ticket interno sin producto ni Feature', 'Producto sin Feature'][i],
  portfolio_id: i < 2 ? portfolio.id : null, initiative_id: i < 2 ? initiative.id : null,
  created_at: new Date(Date.now() - [0, 1, 2, 15][i] * 86400000).toISOString(), due_date: '2020-01-01',
  is_blocked: i === 0, blocked_reason: i === 0 ? 'Confirmación pendiente del cliente; motivo largo disponible en el detalle.' : null,
  requests: { ...p.requests, studio_id: studios[i === 1 ? 1 : 0].id, system_id: i === 2 ? null : i === 1 ? otherSystem.id : system.id, subsystem_id: i === 0 ? subsystem.id : i === 3 ? secondSubsystem.id : null,
    requested_subsystem_id: null, requester_name: 'Solicitante reservado al detalle', requester_area: 'Área reservada al detalle' },
  project_flows: [{ ...p.project_flows[0], current_phase: 'backlog',
    assigned_to: i === 0 ? STAFF['developer@simulado.invalid'].id : i === 2 ? null : STAFF['admin@simulado.invalid'].id,
    checklist_items: Array.from({ length: [18, 3, 0, 4][i] }, (_, n) => ({ id: id(9900 + i * 20 + n), completed: n < [3, 3, 0, 2][i] })) }],
}))
// Two historical flows may share one assignee; show each person only once.
for (const i of [0, 1]) {
  rows[i].project_type = 'dual'
  rows[i].project_flows.push({ ...structuredClone(rows[i].project_flows[0]), id: id(9700 + i), flow_type: 'administrative', assigned_to: STAFF['admin@simulado.invalid'].id })
}
let fixture, vite, browser, base
const captures = [], measurements = []
const json = (route, data) => route.fulfill({ status: 200, contentType: 'application/json', headers: {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range',
  'Content-Range': `0-${Math.max(0, (Array.isArray(data) ? data.length : 1) - 1)}/${Array.isArray(data) ? data.length : 1}`,
}, body: JSON.stringify(data) })
function ticketSnapshot(p) {
  const f = p.project_flows[0]
  return { project_id: p.id, request_id: p.request_id, request_number: p.project_number, workflow_version: 2, project_status: 'active', general_status: p.is_blocked ? 'blocked' : 'in_progress', priority: p.priority, is_blocked: p.is_blocked, blocked_reason: p.blocked_reason,
    flows: [{ id: f.id, flow_type: 'development', phase: f.current_phase, phase_index: 0, phase_count: 8, phase_progress_percent: 0, assignee_id: f.assigned_to, checklist_total: f.checklist_items.length, checklist_completed: f.checklist_items.filter(x => x.completed).length, checklist_progress_percent: 0 }], pending_items: [], pending_fingerprint: 'QA' }
}
before(async () => {
  fixture = await startFixtureServer()
  const env = { VITE_SUPABASE_URL: fixture.url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_simulada_solo_pruebas', VITE_CLIENT_LOGIN_ENABLED: '1', VITE_CLIENT_PORTAL_MOCK: '0' }
  Object.assign(process.env, env)
  vite = await createServer({ root: ROOT, cacheDir: `/tmp/ticketera-card-vite-${new URL(fixture.url).port}`, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } })
  await vite.listen(); base = `http://127.0.0.1:${vite.httpServer.address().port}`
  for (const k of Object.keys(env)) delete process.env[k]
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
})
after(async () => {
  await browser?.close(); await vite?.close(); await fixture?.close()
  if (EVIDENCE) {
    mkdirSync(EVIDENCE, { recursive: true })
    writeFileSync(`${EVIDENCE}/${STAGE}-captures.json`, JSON.stringify({ stage: STAGE, source: STAGE === 'before' ? 'main@f46024bc43cb4e7e173e69d981da3f9e16f0c7d1' : 'verified PRE-PWA source', environment: 'React/Chromium with local Auth/REST fixtures; not hosted E2E', captures, measurements }, null, 2) + '\n')
  }
})
async function capture(page, name, meta, target = page) {
  if (!EVIDENCE) return
  mkdirSync(`${EVIDENCE}/screenshots`, { recursive: true })
  const file = `${STAGE}-${name}.png`
  const data = await target.screenshot({ path: `${EVIDENCE}/screenshots/${file}`, fullPage: target === page, animations: 'disabled' })
  captures.push({ file, ...meta, viewport: page.viewportSize(), sha256: createHash('sha256').update(data).digest('hex') })
}
async function open(theme, width, { email = 'superadmin@simulado.invalid', liveBulk = false, reducedMotion = 'no-preference', storage = {}, emptyCatalog = false, legacyOnly = false } = {}) {
  const context = await browser.newContext({ reducedMotion, viewport: { width, height: width >= 834 ? 1100 : 844 }, locale: 'es-PE' })
  await context.route('**/*', r => ['localhost', '127.0.0.1'].includes(new URL(r.request().url()).hostname) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort())
  await context.addInitScript(t => localStorage.setItem('ticketera-theme', t), theme)
  await context.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value) }, storage)
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.rows = structuredClone(rows); page.bulkCalls = []; page.bulkFail = false; page.bulkDelay = 0; page.errors = []; page.on('pageerror', e => page.errors.push(e.message))
  if (legacyOnly) page.rows[0].initiative_id = null
  await installVisualFixtures(page, fixture.url)
  for (const [path, data] of [['studios',studios], ['catalog_systems', [system, otherSystem]], ['catalog_subsystems', [subsystem, secondSubsystem]], ['portfolios', [portfolio, otherPortfolio]], ['portfolio_initiatives', [initiative, emptyInitiative]]])
    await page.route(`${fixture.url}/rest/v1/${path}?**`, r => json(r, emptyCatalog ? [] : data))
  await page.route(`${fixture.url}/rest/v1/projects?**`, r => {
    const status = new URL(r.request().url()).searchParams.get('status')?.replace('eq.', '') ?? 'active'
    return json(r, (liveBulk ? page.rows.filter(p => p.status === status) : page.rows).map(p => ({ ...p, status, project_flows: p.project_flows.map(f => ({ ...f, current_phase: status === 'active' ? 'backlog' : 'done' })) })))
  })
  await page.route(`${fixture.url}/rest/v1/rpc/operate_board_tickets`, async r => {
    const args = r.request().postDataJSON(); page.bulkCalls.push(args)
    if (page.bulkDelay) await new Promise(resolve => setTimeout(resolve, page.bulkDelay))
    if (page.bulkFail) return r.fulfill({status:500,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({message:'Fallo QA simulado'})})
    for (const p of page.rows.filter(p => args.p_project_ids.includes(p.id))) {
      if (args.p_action === 'set_priority') p.priority = args.p_payload.priority
      if (args.p_action === 'archive') p.status = 'archived'
    }
    return json(r, {updated:args.p_project_ids.length})
  })
  await page.route(`${fixture.url}/rest/v1/rpc/internal_card_colors`, r => json(r, { assignments: OWNER_FIXTURE, colors: [] }))
  await page.route(`${fixture.url}/rest/v1/rpc/get_board_ticket`, r => {
    return json(r, ticketSnapshot(page.rows.find(p => p.id === r.request().postDataJSON().p_project_id)))
  })
  await page.goto(base + '/login'); await page.fill('#email', email); await page.fill('#password', SIMULATED_PASSWORD)
  await page.getByRole('button', { name: 'Iniciar Sesión', exact: true }).click()
  await page.locator('nav[aria-label="Secciones"]').waitFor()
  await page.getByRole('button', { name: 'Boards', exact: true }).click()
  await page.locator('.project-card').first().waitFor(); await page.waitForTimeout(200)
  await installCardOperationFixtures(page, fixture.url, page.cardLog = [])
  return page
}
async function verifyCards(page, status) {
  const cards = page.locator('.project-card')
  assert.equal(await cards.count(), 4)
  assert.equal(await cards.locator('.card-tag-portfolio,.card-number,.card-area,.card-requester,.card-number-row,.card-tag-sep,.card-owner-name,input[type=checkbox],.card-select,button,.assign-toggle,.assign-menu,.card-avatar-empty').count(), 0, 'solo lectura y apertura: sin placeholders, checkbox ni microacciones')
  assert.ok(!(await cards.allInnerTexts()).join(' ').includes(portfolio.name)); assert.ok(!(await cards.allInnerTexts()).join(' ').includes(subsystem.name)); assert.equal(await cards.locator('.card-tag-subproduct').count(),0)
  for (let i = 0; i < rows.length; i++) {
    const card = cards.nth(i), text = await card.innerText()
    assert.equal(await card.locator('.card-title').getAttribute('title'), rows[i].title)
    assert.match(text, i === 0 ? /3\/18/ : i === 1 ? /3\/3/ : i === 2 ? /0\/0/ : /2\/4/)
    assert.doesNotMatch(text, /Sin producto|Sin subproducto|Sin Feature específico|Producto no disponible|Subproducto no disponible|Feature no disponible/)
    const progress = card.locator('.card-progress-fill')
    const ratio = await progress.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
    assert.ok(Math.abs(ratio - [3/18, 1, 0, .5][i]) < .001, 'proporción real del checklist, incluso 0/0')
    assert.ok(!text.includes('Solicitante reservado al detalle') && !text.includes('Área reservada al detalle'))
    if (i < 2) {
      assert.equal(await card.locator('.card-project-line').getAttribute('title'), initiative.name)
      assert.equal(await card.locator('.card-product-line').getAttribute('title'), i === 1 ? otherSystem.name : system.name)
      assert.equal(await card.getByRole('img', {name:`Responsable: ${STAFF[i === 0 ? 'developer@simulado.invalid' : 'admin@simulado.invalid'].full_name}`,exact:true}).getAttribute('title'), STAFF[i === 0 ? 'developer@simulado.invalid' : 'admin@simulado.invalid'].full_name)
    } else {
      assert.equal(await card.locator('.card-project-line,.card-tag-subproduct').count(), 0, 'no reservar líneas vacías')
      if (i === 2) assert.equal(await card.locator('.card-hierarchy,.card-owner').count(), 0, 'sin datos: no hay contenedor ni espacio reservado')
      else {
        assert.equal(await card.locator('.card-product-line').innerText(), system.name)
        assert.equal(await card.locator('.card-product-line > span[aria-hidden]').count(), 0, 'sin separador huérfano')
      }
    }
    if (i === 1) assert.equal(await card.locator('.card-tag-subproduct,.card-product-line > span[aria-hidden]').count(), 0)
    assert.equal(await card.locator('.ticket-age').innerText(), ['Hoy','1d','2d','15d'][i])
    assert.equal(await card.locator('.ticket-age').getAttribute('aria-label'), `Antigüedad: ${['Hoy','1 día en tablero','2 días en tablero','15 días en tablero'][i]}`)
    assert.equal(await card.locator('.ticket-age').getAttribute('title'), await card.locator('.ticket-age').getAttribute('aria-label'))
    for (const u of Object.values(STAFF)) assert.ok(!text.includes(u.full_name), 'no visible assignee names')
    assert.equal(await card.locator('.card-avatar').count(),i===0?2:i===2?0:1,'no repeated avatars per user')
    if (i === 0) assert.equal(await card.locator('.card-blocked').getAttribute('title'), rows[0].blocked_reason)
  }
  const issues = await cards.evaluateAll(els => els.flatMap(card => {
    const result = [], bounds = card.getBoundingClientRect()
    if (bounds.height > 170) result.push(`height ${bounds.height}`)
    const sections = [...card.querySelectorAll('.card-title-row,.card-hierarchy,.card-status-row,.project-card-footer')].map(e => e.getBoundingClientRect())
    const footer = [...card.querySelectorAll('.card-progress,.card-owner')].map(e => e.getBoundingClientRect())
    const overlaps = (a, b) => Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1
    for (let i=0;i<sections.length;i++) for (let j=i+1;j<sections.length;j++) if (overlaps(sections[i],sections[j])) result.push('section overlap')
    if (footer[1] && overlaps(footer[0],footer[1])) result.push('checklist/owner overlap')
    const ownerParts = [...card.querySelectorAll('.card-avatar')].map(e => {const r=e.getBoundingClientRect(),pad=e.matches('.owner-ring')?4:0;return {left:r.left-pad,right:r.right+pad,top:r.top-pad,bottom:r.bottom+pad}})
    for (let i=0;i<ownerParts.length;i++) for (let j=i+1;j<ownerParts.length;j++) if (overlaps(ownerParts[i],ownerParts[j])) result.push('owner/control overlap')
    for (const e of card.querySelectorAll('.card-title-row,.card-hierarchy,.card-status-row,.card-progress,.card-owner')) {
      const r=e.getBoundingClientRect(); if (r.left<bounds.left||r.right>bounds.right+1) result.push(`bounds ${e.className}`)
    }
    const progress = card.querySelector('.card-progress').getBoundingClientRect(), owner = card.querySelector('.card-avatars')?.getBoundingClientRect()
    if (owner && Math.abs((progress.top+progress.bottom-owner.top-owner.bottom)/2)>1) result.push('checklist/avatar misaligned')
    for (const e of card.querySelectorAll('.card-product-line .card-tag-product,.card-product-line .card-tag-subproduct')) if (e.getBoundingClientRect().width < 32) result.push('hidden product/subproduct')
    const separator = card.querySelector('.card-product-line > span[aria-hidden]')
    if (separator && separator.getBoundingClientRect().width < 1) result.push('hidden separator')
    if (Math.abs(card.querySelector('.card-progress-track').getBoundingClientRect().width-30)>1) result.push('track not 30px')
    const title=card.querySelector('.card-title-text'); if(title.getBoundingClientRect().height>42.1)result.push('title >2 lines')
    for(const e of card.querySelectorAll('.card-product-line,.card-project-line')) {if(e.getBoundingClientRect().height>20.1||getComputedStyle(e).textOverflow!=='ellipsis') result.push('hierarchy not single-line ellipsis')}
    return result
  }))
  assert.deepEqual(issues, [], status)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false)
}
for (const theme of ['light', 'dark']) for (const width of [320, 390, 834, 1440]) test(`${STAGE} refined cards ${theme} ${width}px: active, completed, archived`, async () => {
  const page = await open(theme, width)
  try {
    for (const [label, status] of [['Activos', 'active'], ['Completados', 'completed'], ['Archivados', 'archived']]) {
      if (status !== 'active') { await page.getByRole('button', { name: label, exact: true }).click(); await page.locator('.project-list-card').first().waitFor() }
      if (STAGE !== 'before') await verifyCards(page, status)
      measurements.push({ theme, width, status, heights: await page.locator('.project-card').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height * 100) / 100)) })
      if (status === 'active' || theme === 'light' && width === 390) await capture(page, `${theme}-${width}-${status}`, { theme, width, status })
      if (theme === 'light' && width === 1440 && status === 'active') await capture(page, 'card-detail', { theme, width, status }, page.locator('.project-card').first())
      if (status === 'active') {
        await page.getByLabel('Producto',{exact:true}).selectOption(system.id)
        if (STAGE !== 'before') {
          await page.getByLabel('Subproducto',{exact:true}).waitFor()
          assert.equal(await page.getByLabel('Portafolio',{exact:true}).count(),0)
        }
        await capture(page,`${theme}-${width}-classification-filter`,{theme,width,status,view:'dependent-filter'})
        await page.getByRole('button',{name:'Limpiar filtros',exact:true}).click()
      }
    }
    assert.deepEqual(page.errors, [])
  } finally { await page.context().close() }
})
if (STAGE !== 'before') test('Full metadata stays in detail: product, subproduct, project, INT/REQ, requester and area without portfolio', async () => {
  const page = await open('light', 390)
  try {
    await page.locator('.project-card').first().click()
    const dialog=page.getByRole('dialog'); await dialog.waitFor()
    await dialog.getByText(rows[0].project_number,{exact:true}).waitFor()
    const expected=[initiative.name,system.name,subsystem.name,rows[0].requests.requester_name,rows[0].requests.requester_area,rows[0].blocked_reason]
    // Producto/Subproducto llegan con useCatalogs('member') del detalle, después del número: esperar cada valor antes de leer el texto.
    for(const value of expected) await dialog.getByText(value).first().waitFor()
    const text=await dialog.innerText()
    for(const value of expected) assert.ok(text.includes(value),value)
    assert.equal(await dialog.locator('#project-portfolio').count(),0);assert.ok(!(await dialog.innerText()).includes(portfolio.name))
    assert.equal(await dialog.locator('#project-project').inputValue(),initiative.id)
    await dialog.locator('.ticket-hierarchy').scrollIntoViewIfNeeded()
    await capture(page,'full-ticket-detail',{theme:'light',width:390,view:'full-detail'})
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Assignment is available only inside ticket detail and preserves the existing RPC/flow', async () => {
  const page = await open('light', 390)
  const calls = []
  try {
    await page.route(`${fixture.url}/rest/v1/rpc/operate_board_ticket`, r => {
      const args = r.request().postDataJSON(); calls.push(args)
      const p = page.rows.find(p => p.id === args.p_project_id)
      p.project_flows.find(f => f.id === args.p_payload.flow_id).assigned_to = args.p_payload.assignee_id
      return json(r, ticketSnapshot(p))
    })
    assert.equal(await page.locator('.project-card button,.assign-toggle,.assign-menu').count(), 0)
    await page.locator('.project-card').first().click()
    const dialog = page.getByRole('dialog'), select = dialog.getByLabel('Responsable principal', { exact: true })
    await select.selectOption(STAFF['admin@simulado.invalid'].id)
    await dialog.getByRole('button', { name: 'Reasignar', exact: true }).click()
    await page.getByText('Responsable actualizado', { exact: true }).waitFor()
    assert.equal(calls.length, 1)
    assert.equal(calls[0].p_project_id, rows[0].id)
    assert.equal(calls[0].p_action, 'assign')
    assert.deepEqual(calls[0].p_payload, { flow_id: rows[0].project_flows[0].id, assignee_id: STAFF['admin@simulado.invalid'].id })
    assert.match(calls[0].p_idempotency_key, /^[0-9a-f-]{36}$/)
    assert.equal(await select.inputValue(), STAFF['admin@simulado.invalid'].id)
    assert.deepEqual(page.errors, [])
  } finally { await page.context().close() }
})

if (STAGE !== 'before') for (const reducedMotion of ['no-preference','reduce']) test(`Selection mode: mouse, Enter/Space, Escape, Cancel and normal keyboard drag/open (${reducedMotion})`, async () => {
  const page = await open('light', 834,{reducedMotion})
  try {
    const cards = page.locator('.project-card'), first = cards.nth(0), second = cards.nth(1)
    assert.equal(await cards.locator('input[type=checkbox]').count(),0)
    await second.focus(); await page.keyboard.press('Space')
    await page.locator('.is-dragging').waitFor(); await page.keyboard.press('Escape')
    await page.locator('.is-dragging').waitFor({state:'detached'})
    await second.hover(); const rect=await second.boundingBox()
    await page.mouse.move(rect.x+20,rect.y+12);await page.mouse.down();await page.mouse.move(rect.x+20,rect.y+40,{steps:5})
    await page.locator('.is-dragging').waitFor();await page.keyboard.press('Escape');await page.mouse.up()
    await page.locator('.is-dragging').waitFor({state:'detached'})
    assert.equal(await second.getAttribute('aria-pressed'),null)
    await first.focus(); await page.keyboard.press('Enter'); await page.getByRole('dialog').waitFor()
    await page.getByRole('dialog').getByRole('button',{name:'Cerrar',exact:true}).first().click()
    await page.getByRole('button',{name:'Seleccionar',exact:true}).click()
    await first.click(); await second.focus(); await page.keyboard.press('Space')
    assert.equal(await page.getByRole('dialog').count(),0)
    assert.equal(await page.locator('.project-card.is-selected').count(),2)
    const bar = page.getByRole('region',{name:'Acciones masivas'})
    await bar.getByText('2 seleccionados',{exact:true}).waitFor()
    assert.equal(await first.getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('[data-rfd-drag-handle-draggable-id]').count(),0,'drag disabled in selection mode')
    await page.keyboard.press('Enter'); assert.equal(await page.locator('.project-card.is-selected').count(),1)
    await page.keyboard.press('Enter'); assert.equal(await page.locator('.project-card.is-selected').count(),2)
    await page.locator('#bulk-priority').click(); await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('button',{name:'Cancelar selección',exact:true}).getAttribute('aria-pressed'),'true','closing dropdown does not cancel selection')
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'Seleccionar',exact:true}).waitFor()
    assert.equal(await page.locator('.project-card.is-selected').count(),0)
    assert.equal(await bar.count(),0)
    await page.getByRole('button',{name:'Seleccionar',exact:true}).click(); await first.click()
    await bar.getByRole('button',{name:'Cancelar',exact:true}).click()
    assert.equal(await first.getAttribute('aria-pressed'),null)
    await first.click(); await page.getByRole('dialog').waitFor()
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Existing bulk RPC: exact selected IDs, priority and archive, for superadmin/admin/developer', async () => {
  for (const role of ['superadmin','admin','developer']) {
    const page=await open('dark',390,{email:`${role}@simulado.invalid`,liveBulk:true})
    try {
      const select=()=>page.getByRole('button',{name:'Seleccionar',exact:true}).click()
      const pick=async()=>{await page.locator('.project-card').nth(0).click();await page.locator('.project-card').nth(1).click()}
      await select(); await pick(); await page.locator('#bulk-priority').click()
      await page.getByRole('option',{name:'Alto',exact:true}).click()
      await page.getByText('Prioridad actualizada en 2 tickets',{exact:true}).waitFor()
      assert.equal(page.bulkCalls.length,1)
      const priority=page.bulkCalls[0]
      assert.deepEqual(priority.p_project_ids,[rows[0].id,rows[1].id]); assert.equal(priority.p_action,'set_priority');assert.deepEqual(priority.p_payload,{priority:'high'})
      assert.match(priority.p_idempotency_key,/^[0-9a-f-]{36}$/)
      assert.equal(await page.locator('.project-card.is-selected').count(),0)
      assert.equal(await page.locator(`.project-card[data-ticket-id="${rows[0].id}"]`).getAttribute('data-priority'),'high')
      await select(); await pick()
      page.once('dialog',d=>d.accept())
      await page.getByRole('region',{name:'Acciones masivas'}).getByRole('button',{name:'Archivar',exact:true}).click()
      await page.getByText('2 tickets archivados',{exact:true}).waitFor()
      assert.equal(page.bulkCalls.length,2)
      const archive=page.bulkCalls[1]
      assert.deepEqual(archive.p_project_ids,[rows[0].id,rows[1].id]);assert.equal(archive.p_action,'archive');assert.deepEqual(archive.p_payload,{})
      assert.notEqual(archive.p_idempotency_key,priority.p_idempotency_key)
      assert.equal(await page.locator('.project-card').count(),2)
      assert.deepEqual(page.errors,[])
    } finally {await page.context().close()}
  }
})

if (STAGE !== 'before') test('Bulk failure keeps selection; busy guard, filter reset, view change and mobile action bar', async () => {
  const page=await open('light',320,{liveBulk:true})
  try {
    await page.getByRole('button',{name:'Seleccionar',exact:true}).click()
    await page.locator('.project-card').nth(0).click();await page.locator('.project-card').nth(1).click()
    const bar=page.getByRole('region',{name:'Acciones masivas'})
    const box=await bar.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=320)
    await capture(page,'selection-320',{theme:'light',width:320,view:'selection'})
    page.bulkFail=true;page.bulkDelay=350
    await page.locator('#bulk-priority').click();await page.getByRole('option',{name:'Bajo',exact:true}).click()
    await page.waitForFunction(()=>document.querySelector('[aria-label="Acciones masivas"]')?.getAttribute('aria-busy')==='true')
    assert.equal(await bar.getByRole('button',{name:'Archivar',exact:true}).isDisabled(),true)
    await page.getByText('No se pudo completar la operación. Comprueba la conexión y vuelve a intentarlo.',{exact:true}).waitFor()
    assert.equal(await page.locator('.project-card.is-selected').count(),2)
    assert.equal(page.bulkCalls.length,1)
    page.bulkFail=false;page.bulkDelay=0
    await page.locator('input[type=search]').fill('Ticket interno')
    assert.equal(await page.locator('.project-card.is-selected').count(),0)
    await page.locator('.project-card').click()
    await page.locator('#bulk-priority').click();await page.getByRole('option',{name:'Medio',exact:true}).click()
    await page.getByText('Prioridad actualizada en 1 ticket',{exact:true}).waitFor()
    assert.deepEqual(page.bulkCalls[1].p_project_ids,[rows[2].id],'hidden tickets not included')
    await page.locator('input[type=search]').fill('')
    await page.getByRole('button',{name:'Seleccionar',exact:true}).click();await page.locator('.project-card').first().click()
    await page.getByRole('button',{name:'Tabla',exact:true}).click()
    await page.locator('.data-view tbody tr').first().waitFor()
    await bar.waitFor({state:'detached'})
    await page.getByRole('button',{name:'Kanban',exact:true}).click()
    await page.getByRole('button',{name:'Seleccionar',exact:true}).waitFor()
    assert.equal(await page.locator('.project-card.is-selected').count(),0)
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Viewer: no selection/bulk actions, normal keyboard access to ticket remains', async () => {
  const page=await open('dark',1440,{email:'viewer@simulado.invalid'})
  try {
    assert.equal(await page.getByRole('button',{name:'Seleccionar',exact:true}).count(),0)
    assert.equal(await page.getByRole('region',{name:'Acciones masivas'}).count(),0)
    await page.locator('.project-card').first().focus();await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor()
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') for (const theme of ['light','dark']) test(`Dependent subproduct and independent project combine with all filters, search and clear (${theme})`,async()=>{
 const page=await open(theme,390), filter=name=>page.getByLabel(name,{exact:true})
 const ids=()=>page.locator('.project-card').evaluateAll(els=>els.map(el=>el.dataset.ticketId))
 try {
  assert.equal(await filter('Portafolio').count(),0)
  assert.equal(await filter('Subproducto').count(),0,'sin Producto seleccionado no se reserva un selector vacío')
  await filter('Producto').selectOption(system.id)
  const labels=await page.locator('.board-filter-group .prio-select-label,.board-filter-group .toolbar-field > span').allTextContents()
  assert.deepEqual(labels.map(t=>t.trim()),['Prioridad','Estudio','Producto','Subproducto','Feature','Responsable'])
  assert.deepEqual(await filter('Subproducto').locator('option').evaluateAll(els=>els.map(el=>el.value)),['all',subsystem.id,secondSubsystem.id])
  await filter('Subproducto').selectOption(subsystem.id); assert.deepEqual(await ids(),[rows[0].id])
  await filter('Feature').selectOption(initiative.id); assert.deepEqual(await ids(),[rows[0].id])
  await filter('Producto').selectOption(otherSystem.id)
  assert.equal(await filter('Subproducto').count(),0,'producto sin subproductos: no control vacío ni deshabilitado')
  assert.equal(await page.evaluate(()=>localStorage.getItem('kanban_subproductFilter')),'all')
  assert.equal(await filter('Feature').inputValue(),initiative.id,'Feature permanece independiente')
  assert.deepEqual(await ids(),[rows[1].id])
  await filter('Producto').selectOption('all'); assert.deepEqual(await ids(),[rows[0].id,rows[1].id],'Feature compartido')
  await filter('Producto').selectOption(system.id); assert.equal(await filter('Subproducto').inputValue(),'all')
  await filter('Subproducto').selectOption(secondSubsystem.id)
  await page.getByText('Sin tickets con los filtros aplicados',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Limpiar filtros',exact:true}).last().click()
  assert.equal((await ids()).length,4)
  await filter('Producto').selectOption(system.id); await filter('Subproducto').selectOption(subsystem.id)
  await filter('Feature').selectOption(initiative.id); await filter('Estudio').selectOption(studios[0].id)
  await filter('Responsable').selectOption(STAFF['developer@simulado.invalid'].id)
  await page.locator('#board-priority-filter').click(); await page.getByRole('option',{name:'Medio',exact:true}).click()
  await page.locator('input[type=search]').fill('  beneficiarios  '); assert.deepEqual(await ids(),[rows[0].id])
  await page.getByRole('button',{name:'Seleccionar',exact:true}).click(); await page.locator('.project-card').click()
  await page.getByRole('region',{name:'Acciones masivas'}).waitFor()
  await page.getByRole('button',{name:'Limpiar filtros',exact:true}).click()
  for(const label of ['Producto','Feature','Estudio','Responsable']) assert.equal(await filter(label).inputValue(),'all')
  assert.equal(await filter('Subproducto').count(),0)
  assert.equal(await page.locator('input[type=search]').inputValue(),'')
  assert.equal(await page.locator('.is-selected,[aria-label="Acciones masivas"]').count(),0)
  await page.getByRole('button',{name:'Seleccionar',exact:true}).waitFor()
  await page.locator('input[type=search]').fill(subsystem.name); assert.deepEqual(await ids(),[rows[0].id],'búsqueda incluye Subproducto')
  await page.locator('input[type=search]').fill(portfolio.name); assert.equal((await ids()).length,0,'no buscar por Portafolio')
  await page.getByRole('button',{name:'Limpiar filtros',exact:true}).last().click(); assert.equal((await ids()).length,4)
  assert.deepEqual(page.errors,[])
 } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Obsolete portfolio preference is removed while valid project, classification and owner preferences survive',async()=>{
 const page=await open('light',834,{storage:{kanban_portfolioFilter:`p:${otherPortfolio.id}`,kanban_projectFilter:initiative.id,kanban_productFilter:system.id,kanban_subproductFilter:subsystem.id,kanban_studioFilter:studios[0].id,kanban_userFilter:STAFF['developer@simulado.invalid'].id}})
 try {
  assert.equal(await page.getByLabel('Feature',{exact:true}).inputValue(),initiative.id)
  assert.equal(await page.getByLabel('Producto',{exact:true}).inputValue(),system.id)
  assert.equal(await page.getByLabel('Subproducto',{exact:true}).inputValue(),subsystem.id)
  assert.equal(await page.getByLabel('Responsable',{exact:true}).inputValue(),STAFF['developer@simulado.invalid'].id)
  assert.equal(await page.getByLabel('Portafolio',{exact:true}).count(),0)
  assert.equal(await page.evaluate(()=>localStorage.getItem('kanban_portfolioFilter')),null)
  assert.equal(await page.locator('.project-card').count(),1)
 } finally {await page.context().close()}
 const empty=await open('dark',320,{emptyCatalog:true})
 try {
  for(const name of ['Producto','Subproducto','Feature','Portafolio','Estudio']) assert.equal(await empty.getByLabel(name,{exact:true}).count(),0)
  assert.equal(await empty.locator('.card-hierarchy').count(),0)
  assert.deepEqual(empty.errors,[])
 } finally {await empty.context().close()}
})

if (STAGE !== 'before') test('Detail, Table, Gantt, Roadmap and CSV restore Subproducto but cards and all ticket surfaces omit Portafolio',async()=>{
 const page=await open('light',834)
 try {
  await page.getByLabel('Feature',{exact:true}).selectOption(initiative.id)
  assert.equal(await page.locator('.project-card .card-tag-subproduct,.project-card .card-tag-portfolio').count(),0)
  await page.getByRole('button',{name:'Tabla',exact:true}).click(); await page.locator('.data-view tbody tr').first().waitFor()
  assert.equal(await page.locator('.data-view tbody tr').count(),2)
  assert.ok((await page.locator('main').innerText()).includes(subsystem.name))
  assert.doesNotMatch(await page.locator('main').innerText(),/Portafolio/)
  const download=page.waitForEvent('download'); await page.getByRole('button',{name:'Exportar CSV',exact:true}).click()
  const csv=readFileSync(await (await download).path(),'utf8')
  assert.match(csv,/Subproducto/);assert.match(csv,/Feature/);assert.ok(csv.includes(subsystem.name)&&csv.includes(initiative.name));assert.doesNotMatch(csv,/Portafolio/)
  await capture(page,'table-hierarchy',{theme:'light',width:834,view:'table'})
  for(const view of ['Gantt','Roadmap']){
   await page.getByRole('button',{name:view,exact:true}).click();await page.locator(view==='Gantt'?'.gantt-ticket':'.roadmap-quarter').first().waitFor()
   assert.ok((await page.locator('main').innerText()).includes(subsystem.name));assert.doesNotMatch(await page.locator('main').innerText(),/Portafolio/)
  }
  await page.getByRole('button',{name:'Kanban',exact:true}).click();await page.locator('.project-card').first().click()
  const detail=page.getByRole('dialog');await detail.getByText(subsystem.name,{exact:true}).waitFor()
  assert.doesNotMatch(await detail.innerText(),/Portafolio/);assert.equal(await detail.locator('#project-portfolio').count(),0)
  assert.equal(await detail.locator('#project-project').inputValue(),initiative.id)
  await detail.getByRole('button',{name:'Cerrar',exact:true}).first().click()
  for(const state of ['Completados','Archivados']){
   await page.getByRole('button',{name:state,exact:true}).click();await page.locator('.project-list-card').first().waitFor()
   assert.equal(await page.locator('.project-list-card').count(),2)
   assert.equal(await page.locator('.project-list-card .card-tag-subproduct,.project-list-card .card-tag-portfolio').count(),0)
  }
  assert.deepEqual(page.errors,[])
 } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Internal creation enforces dependent Subproducto and sends Feature to the atomic card operation',async()=>{
 const page=await open('dark',390)
 try {
  await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Nuevo ticket'});await dialog.waitFor()
  assert.equal(await dialog.locator('#nt-portfolio').count(),0);assert.doesNotMatch(await dialog.innerText(),/Portafolio/)
  await dialog.locator('#nt-system').selectOption(system.id)
  assert.deepEqual(await dialog.locator('#nt-subsystem option').evaluateAll(els=>els.map(el=>el.value)),['',subsystem.id,secondSubsystem.id])
  await dialog.locator('#nt-subsystem').selectOption(secondSubsystem.id)
  await dialog.locator('#nt-system').selectOption(otherSystem.id);assert.equal(await dialog.locator('#nt-subsystem').count(),0)
  await dialog.locator('#nt-system').selectOption(system.id);assert.equal(await dialog.locator('#nt-subsystem').inputValue(),'')
  await dialog.locator('#nt-project').selectOption(emptyInitiative.id)
  await dialog.locator('#nt-title').fill('Creación interna con clasificación correcta')
  await dialog.locator('#nt-description').fill('Datos ficticios para comprobar validación y relaciones reales del catálogo.')
  await dialog.locator('#nt-requester').fill('Solicitante ficticio')
  await dialog.locator('#nt-studio').selectOption(studios[0].id)
  await dialog.locator('#nt-code').selectOption({label:'ARAPA'})
  await dialog.locator('#nt-type').selectOption({index:1})
  await dialog.locator(`input[name="assignees"][value="${STAFF['developer@simulado.invalid'].id}"]`).check()
  await dialog.getByRole('button',{name:'Crear ticket',exact:true}).click()
  await dialog.getByRole('alert').getByText(/Subproducto/).waitFor();assert.equal(page.cardLog.length,0)
  await dialog.locator('#nt-subsystem').selectOption(secondSubsystem.id)
  await dialog.locator('#nt-system').scrollIntoViewIfNeeded();await capture(page,'create-classification',{theme:'dark',width:390,view:'internal-create'})
  await dialog.locator('#nt-project').scrollIntoViewIfNeeded();await capture(page,'create-project',{theme:'dark',width:390,view:'project-selector'})
  await dialog.getByRole('button',{name:'Crear ticket',exact:true}).click()
  await page.getByText('Ticket REQ26-9990 creado.',{exact:true}).waitFor()
  assert.equal(page.cardLog.filter(c => c.name === 'commit_card_operation').length,1);const sent=page.cardLog.find(c=>c.name==='prepare_card_operation').args.p_payload.data
  assert.equal(sent.system_id,system.id);assert.equal(sent.subsystem_id,secondSubsystem.id)
  assert.equal(sent.initiative_id,emptyInitiative.id);assert.equal(sent.portfolio_id,undefined,'padre técnico resuelto en servidor desde Feature')
  assert.deepEqual(page.errors,[])
 } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Project association edits derive the correct parent, allow explicit removal and preserve historical parent-only records',async()=>{
 const page=await open('light',390),calls=[]
 try {
  const originalFlows=structuredClone(page.rows[0].project_flows)
  await page.route(`${fixture.url}/rest/v1/rpc/set_project_portfolio`,r=>{
   const args=r.request().postDataJSON();calls.push(args)
   const record=page.rows.find(p=>p.id===args.p_project_id);record.portfolio_id=args.p_portfolio_id;record.initiative_id=args.p_initiative_id
   return json(r,{project_id:record.id,portfolio_id:record.portfolio_id,initiative_id:record.initiative_id})
  })
  await page.locator('.project-card').first().click();const dialog=page.getByRole('dialog')
  await dialog.locator('#project-project').selectOption(emptyInitiative.id)
  await dialog.getByRole('button',{name:'Guardar Feature',exact:true}).click();await page.getByText('Feature actualizada',{exact:true}).waitFor()
  assert.deepEqual(calls[0],{p_project_id:rows[0].id,p_portfolio_id:otherPortfolio.id,p_initiative_id:emptyInitiative.id})
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Guardar Feature'&&b.disabled))
  await dialog.locator('#project-project').selectOption('none')
  const removed=page.waitForResponse(r=>r.url().endsWith('/rpc/set_project_portfolio'))
  await dialog.getByRole('button',{name:'Guardar Feature',exact:true}).click()
  await removed
  await page.waitForFunction(()=>document.querySelector('#project-project')?.value==='none')
  assert.deepEqual(calls[1],{p_project_id:rows[0].id,p_portfolio_id:null,p_initiative_id:null})
  assert.deepEqual(page.rows[0].project_flows,originalFlows)
  assert.deepEqual(page.errors,[])
 } finally {await page.context().close()}
 const legacy=await open('dark',390,{legacyOnly:true})
 try {
  await legacy.locator('.project-card').first().click();const dialog=legacy.getByRole('dialog')
  assert.equal(await dialog.locator('#project-project').inputValue(),'preserve')
  assert.equal(await dialog.getByRole('button',{name:'Guardar Feature',exact:true}).isDisabled(),true)
  assert.doesNotMatch(await dialog.innerText(),/Portafolio/)
  assert.equal(legacy.rows[0].portfolio_id,portfolio.id);assert.equal(legacy.rows[0].initiative_id,null)
  assert.deepEqual(legacy.errors,[])
 } finally {await legacy.context().close()}
})

if (STAGE !== 'before') test('Reopen, archive and server history retain their existing actions and independent audit keys',async()=>{
 const page=await open('light',834),calls=[],events=[]
 const snapshot=ticketSnapshot(page.rows[1]);snapshot.project_status='completed';snapshot.general_status='done';snapshot.flows[0].phase='done'
 try {
  await page.route(`${fixture.url}/rest/v1/rpc/get_board_ticket`,r=>json(r,snapshot))
  await page.route(`${fixture.url}/rest/v1/request_events?**`,r=>json(r,events))
  await page.route(`${fixture.url}/rest/v1/rpc/operate_board_ticket`,r=>{
   const args=r.request().postDataJSON();calls.push(args)
   if(args.p_action==='reopen'){snapshot.project_status='active';snapshot.general_status='in_progress';snapshot.flows[0].phase=args.p_payload.to_phase}
   if(args.p_action==='archive')snapshot.project_status='archived'
   events.push({id:calls.length,action:args.p_action==='reopen'?'reopened':'archived',details:args.p_payload,actor_id:STAFF['superadmin@simulado.invalid'].id,created_at:new Date().toISOString()})
   return json(r,snapshot)
  })
  await page.locator('.project-card').nth(1).click();const detail=page.getByRole('dialog',{name:'Detalle del ticket'})
  await detail.getByRole('button',{name:'Reabrir ticket',exact:true}).click()
  const reopen=page.getByRole('dialog',{name:'Reabrir ticket'})
  await reopen.locator('#reopen-phase').selectOption('analysis');await reopen.locator('#reopen-reason').fill('Revisión solicitada por el cliente')
  await reopen.getByRole('button',{name:'Reabrir ticket',exact:true}).click();await page.getByText('Ticket reabierto',{exact:true}).waitFor()
  assert.equal(calls[0].p_action,'reopen');assert.equal(calls[0].p_project_id,rows[1].id)
  assert.deepEqual(calls[0].p_payload,{flow_id:rows[1].project_flows[0].id,to_phase:'analysis',reason:'Revisión solicitada por el cliente'})
  page.once('dialog',d=>d.accept())
  await detail.getByRole('button',{name:'Archivar',exact:true}).click();await page.getByText('Ticket archivado',{exact:true}).waitFor()
  assert.equal(calls[1].p_action,'archive');assert.equal(calls[1].p_project_id,rows[1].id)
  assert.notEqual(calls[0].p_idempotency_key,calls[1].p_idempotency_key)
  await detail.getByRole('tab',{name:'Historial',exact:true}).click()
  await detail.getByText('Ticket reabierto',{exact:true}).waitFor();await detail.getByText('Archivado',{exact:true}).last().waitFor()
  assert.doesNotMatch(await detail.innerText(),/Portafolio/);assert.deepEqual(page.errors,[])
 } finally {await page.context().close()}
})

if(STAGE!=='before') for(const theme of ['light','dark']) test(`PRE-PWA manual batch ${theme}: count, independent assignees, checklist/notes and safe upload retry`,{timeout:30000},async()=>{
 const page=await open(theme,390)
 try{
  await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
  const d=page.getByRole('dialog',{name:'Nuevo ticket'});await d.getByLabel('Interno u operativo').check()
  await d.locator('#nt-title').fill('Tarjetas independientes de QA')
  await d.locator('#nt-description').fill('Contenido sintético de creación manual, sin solicitudes existentes.')
  for (const person of [STAFF['admin@simulado.invalid'].id,STAFF['developer@simulado.invalid'].id]) await d.locator(`input[name="assignees"][value="${person}"]`).check()
  await d.locator('#nt-phase').selectOption('analysis');await d.locator('#nt-project').selectOption(initiative.id)
  await d.locator('#nt-observations').fill('Observación que se replica')
  await d.locator('#nt-checklist').fill('Primera tarea\nSegunda tarea')
  await d.locator('#ticket-attachments').setInputFiles([{name:'qa.txt',mimeType:'text/plain',buffer:Buffer.from('a')}]);await d.locator('.attachment-file').waitFor()
  await d.getByRole('status').getByText('2 tarjetas',{exact:false}).waitFor()
  await d.locator('#nt-assignees').scrollIntoViewIfNeeded();await capture(page,`batch-${theme}-390`,{theme,width:390,view:'manual-batch'})
  page.cardUploadFailures=1
  await d.getByRole('button',{name:'Crear tarjetas'}).click()
  await d.getByRole('alert').getByText(/No se completaron los adjuntos/).waitFor()
  assert.equal(page.cardRequests.filter(c=>c.name==='commit_card_operation').length,0)
  assert.equal(await d.locator('#nt-title').isDisabled(),true,'intent immutable after uncertain upload')
  await d.getByRole('button',{name:'Reintentar creación'}).click()
  await page.getByText(/2 tarjetas creadas:/).waitFor()
  const sent=page.cardRequests.filter(c=>c.name==='prepare_card_operation');assert.equal(sent.length,2)
  assert.equal(sent[0].args.p_idempotency_key,sent[1].args.p_idempotency_key)
  assert.deepEqual(sent[0].args.p_payload.assignees,[STAFF['admin@simulado.invalid'].id,STAFF['developer@simulado.invalid'].id].sort())
  assert.deepEqual(sent[0].args.p_payload.data.checklist,['Primera tarea','Segunda tarea']);assert.equal(sent[0].args.p_payload.data.observations,'Observación que se replica')
  assert.equal(page.cardRequests.filter(c=>c.name==='commit_card_operation').length,1)
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('ticketera_pending_card_operation')),null)
  assert.deepEqual(page.errors,[])
 }finally{await page.context().close()}
})
if(STAGE!=='before') test('PRE-PWA duplicate: contextual mouse/keyboard menu and detail action create internal copy; historical author remains explicit',{timeout:30000},async()=>{
 const page=await open('dark',390)
 try{
  const card=page.locator('.project-card').first();await card.click({button:'right'})
  await page.getByRole('menuitem',{name:'Duplicar tarjeta'}).click()
  let d=page.getByRole('dialog',{name:'Duplicar tarjeta',exact:true});await d.getByText(/1 tarjeta interna independiente/).waitFor()
  await capture(page,'duplicate-dark-390',{theme:'dark',width:390,view:'duplicate'})
  await d.getByRole('button',{name:'Cancelar',exact:true}).click();assert.equal(page.cardRequests.length,0)
  await card.focus();await card.press('Shift+F10');assert.equal(await page.getByRole('menuitem').evaluate(e=>e===document.activeElement),true)
  await page.keyboard.press('Escape');assert.equal(await page.getByRole('menu').count(),0)
  await card.click();await page.locator('.modal-panel').getByRole('button',{name:'Duplicar tarjeta',exact:true}).click()
  d=page.getByRole('dialog',{name:'Duplicar tarjeta',exact:true});await d.getByRole('button',{name:'Duplicar tarjeta',exact:true}).click()
  await page.getByText('1 tarjeta confirmada').waitFor()
  assert.equal(page.cardRequests[0].args.p_payload.kind,'duplicate');assert.equal(page.cardRequests[0].args.p_payload.source_id,rows[0].id)
  assert.deepEqual(Object.keys(page.cardRequests[0].args.p_payload).sort(),['kind','source_id'])
  await page.route(`${fixture.url}/rest/v1/card_comment_history?**`,r=>json(r,[{id:id(777),source_project_id:rows[1].id,source_ticket_number:'INT25-0100',source_author_name:'Autora histórica importada',source_created_at:'2025-02-01T12:00:00Z',content:'Comentario original con procedencia'}]))
  await page.getByRole('tab',{name:'Comentarios'}).click()
  await page.getByRole('region').count() // no hosted request; only fixture reads
  await page.getByText('Comentarios históricos copiados',{exact:true}).waitFor();await page.getByText('Autora histórica importada',{exact:true}).waitFor()
  await page.getByText('Comentario original con procedencia',{exact:true}).waitFor()
  const historySection=page.getByRole('region',{name:'Comentarios históricos copiados'});await historySection.scrollIntoViewIfNeeded()
  await capture(page,'copied-comments-dark-390',{theme:'dark',width:390,view:'historical-comments'},historySection)
  assert.deepEqual(page.errors,[])
 }finally{await page.context().close()}
})
if(STAGE!=='before') test('PRE-PWA interrupted creation blocks a second intent and recovers the durable receipt',{timeout:30000},async()=>{
 const page=await open('light',320)
 try{
  await page.evaluate(()=>sessionStorage.setItem('ticketera_pending_card_operation','00000000-0000-4000-8000-000000000555'))
  await page.route(`${fixture.url}/rest/v1/rpc/commit_card_operation`,r=>json(r,{operation_id:'00000000-0000-4000-8000-000000000555',tickets:[{id:rows[0].id,request_id:rows[0].request_id,number:'INT26-9555'}]}))
  await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
  const d=page.getByRole('dialog',{name:'Operación pendiente'});await d.getByRole('button',{name:'Reintentar confirmación'}).click()
  await page.getByText('1 tarjeta confirmada').waitFor();assert.equal(await page.evaluate(()=>sessionStorage.getItem('ticketera_pending_card_operation')),null)
  assert.equal(page.cardRequests.filter(c=>c.name==='prepare_card_operation').length,0)
 }finally{await page.context().close()}
})
if(STAGE!=='before') for(const email of ['developer@simulado.invalid','viewer@simulado.invalid']) test(`PRE-PWA creation/copy controls respect ${email}`,{timeout:20000},async()=>{
 const page=await open('light',320,{email})
 try{
  assert.equal(await page.getByRole('button',{name:'Nuevo ticket',exact:true}).count(),0)
  await page.locator('.project-card').first().click({button:'right'});assert.equal(await page.getByRole('menuitem',{name:'Duplicar tarjeta'}).count(),0)
  await page.locator('.project-card').first().click();assert.equal(await page.getByRole('button',{name:'Duplicar tarjeta',exact:true}).count(),0)
 }finally{await page.context().close()}
})

if(STAGE!=='before') for(const theme of ['light','dark']) for(const width of [320,390,834,1440]) test(`PRE-PWA form geometry ${theme} ${width}px: multi-selection and duplicate dialog`,{timeout:20000},async()=>{
 const page=await open(theme,width)
 try{
  await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
  const d=page.getByRole('dialog',{name:'Nuevo ticket'});await d.getByLabel('Interno u operativo').check()
  for (const person of [STAFF['admin@simulado.invalid'].id,STAFF['developer@simulado.invalid'].id]) await d.locator(`input[name="assignees"][value="${person}"]`).check()
  await d.locator('#nt-assignees').scrollIntoViewIfNeeded()
  await d.getByRole('status').getByText('2 tarjetas',{exact:false}).waitFor()
  const b=await d.getByRole('button',{name:'Crear tarjetas'}).boundingBox(),r=await d.boundingBox()
  assert.ok(b.y>=r.y && b.y+b.height<=r.y+r.height+1);assert.ok(r.x>=0 && r.x+r.width<=width+1)
  await d.getByRole('button',{name:'Crear tarjetas'}).click();await d.getByRole('alert').getByText(/Completa:/).waitFor()
  await d.locator('#nt-assignees').scrollIntoViewIfNeeded()
  await capture(page,`manual-${theme}-${width}`,{theme,width,view:'manual-dialog'},d)
  await d.getByRole('button',{name:'Cancelar',exact:true}).click()
  const card=page.locator('.project-card').first();await card.focus();await card.press('Shift+F10')
  await page.getByRole('menuitem',{name:'Duplicar tarjeta'}).click()
  const copy=page.getByRole('dialog',{name:'Duplicar tarjeta',exact:true}),cr=await copy.boundingBox()
  assert.ok(cr.x>=0 && cr.x+cr.width<=width+1 && cr.y>=0 && cr.y+cr.height<=page.viewportSize().height+1)
  await capture(page,`duplicate-${theme}-${width}-panel`,{theme,width,view:'duplicate-dialog'},copy)
  await copy.getByRole('button',{name:'Cancelar',exact:true}).click()
  assert.equal(page.cardRequests.length,0);assert.deepEqual(page.errors,[])
 }finally{await page.context().close()}
})

if(STAGE!=='before') test('Iteration2 checkbox selection is additive by tap and keyboard, with independent counters and read-only observations',{timeout:25000},async()=>{
 const page=await open('dark',320)
 try{
  await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
  const d=page.getByRole('dialog',{name:'Nuevo ticket'}),boxes=d.locator('input[name="assignees"]')
  assert.equal(await d.locator('select[multiple]').count(),0)
  for(let i=0;i<3;i++)await boxes.nth(i).click()
  assert.equal(await boxes.evaluateAll(els=>els.filter(e=>e.checked).length),3)
  await d.getByText('3 responsables seleccionados',{exact:true}).waitFor();await d.getByText('3 tarjetas',{exact:true}).waitFor()
  await boxes.nth(1).click();assert.equal(await boxes.nth(0).isChecked(),true);assert.equal(await boxes.nth(2).isChecked(),true)
  await boxes.nth(0).focus();await page.keyboard.press('Space');assert.equal(await boxes.nth(0).isChecked(),false);assert.equal(await boxes.nth(2).isChecked(),true)
  await d.getByText('1 responsable seleccionado',{exact:true}).waitFor();await d.getByText('1 tarjeta',{exact:true}).waitFor()
  assert.match(await d.locator('p[role="status"]').last().innerText(),/^Se creará 1 tarjeta,/)
  for(const box of await boxes.all()){const rect=await box.locator('..').boundingBox();assert.ok(rect.height>=44)}
  await boxes.nth(2).scrollIntoViewIfNeeded();await capture(page,'checkbox-selection-dark-320',{theme:'dark',width:320,view:'additive-checkboxes'},d)
  await d.getByRole('button',{name:'Cancelar',exact:true}).click();await page.locator('.project-card').first().click()
  assert.equal(await page.getByRole('button',{name:'Guardar observaciones',exact:true}).count(),0)
  assert.equal(await page.locator('#ticket-observations').count(),0)
  assert.deepEqual(page.errors,[])
 }finally{await page.context().close()}
})
