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
const system = { id: id(9801), name: 'Quipu · Gestión contable y tributaria para empresas del estudio', is_active: true, sort_order: 1 }
const otherSystem = { id: id(9810), name: 'QuipuFac · Facturación electrónica', is_active: true, sort_order: 2 }
const subsystem = { id: id(9802), system_id: system.id, name: 'Escritorio · Reportes consolidados de múltiples establecimientos', is_active: true }
const portfolio = { id: id(9803), name: 'Gestión corporativa · Portafolio conservado exclusivamente en detalle y administración', is_active: true, sort_order: 1 }
const initiative = { id: id(9804), portfolio_id: portfolio.id, name: 'Beneficiarios finales · Identificación y verificación de estructuras empresariales', is_active: true, sort_order: 1 }
const otherPortfolio = { id: id(9811), name: 'Operaciones', is_active: true, sort_order: 2 }
const emptyInitiative = { id: id(9812), portfolio_id: otherPortfolio.id, name: 'Cierre de operaciones', is_active: true, sort_order: 2 }
const studios = [{ id: id(177), name: 'Estudio Central', is_active: true }, { id: id(178), name: 'Estudio Norte', is_active: true }]
STAFF['developer@simulado.invalid'].full_name = 'Ana María Fernández de los Andes · Desarrollo y operaciones'
STAFF['admin@simulado.invalid'].full_name = 'Marco Tupa · Administración y seguimiento de proyectos'
const rows = kanbanProjects.slice(0, 4).map((p, i) => ({
  ...structuredClone(p),
  title: ['Consulta de beneficiarios finales y documentación completa de estructuras empresariales con múltiples establecimientos relacionados', 'Consulta de beneficiarios.', 'Ticket interno sin producto ni proyecto', 'Producto sin proyecto'][i],
  portfolio_id: i < 2 ? portfolio.id : null, initiative_id: i < 2 ? initiative.id : null,
  created_at: new Date(Date.now() - [0, 1, 2, 15][i] * 86400000).toISOString(), due_date: '2020-01-01',
  is_blocked: i === 0, blocked_reason: i === 0 ? 'Confirmación pendiente del cliente; motivo largo disponible en el detalle.' : null,
  requests: { ...p.requests, studio_id: studios[i === 1 ? 1 : 0].id, system_id: i === 2 ? null : i === 1 ? otherSystem.id : system.id, subsystem_id: i === 0 ? subsystem.id : null,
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
    writeFileSync(`${EVIDENCE}/${STAGE}-captures.json`, JSON.stringify({ stage: STAGE, source: STAGE === 'before' ? 'main@e60ad2694b205dd478354327f9c95752024ca676' : 'verified product/project hierarchy source', environment: 'React/Chromium with local Auth/REST fixtures; not hosted E2E', captures, measurements }, null, 2) + '\n')
  }
})
async function capture(page, name, meta, target = page) {
  if (!EVIDENCE) return
  mkdirSync(`${EVIDENCE}/screenshots`, { recursive: true })
  const file = `${STAGE}-${name}.png`
  const data = await target.screenshot({ path: `${EVIDENCE}/screenshots/${file}`, fullPage: target === page, animations: 'disabled' })
  captures.push({ file, ...meta, viewport: page.viewportSize(), sha256: createHash('sha256').update(data).digest('hex') })
}
async function open(theme, width, { email = 'superadmin@simulado.invalid', liveBulk = false, reducedMotion = 'no-preference', storage = {}, emptyCatalog = false } = {}) {
  const context = await browser.newContext({ reducedMotion, viewport: { width, height: width >= 834 ? 1100 : 844 }, locale: 'es-PE' })
  await context.route('**/*', r => ['localhost', '127.0.0.1'].includes(new URL(r.request().url()).hostname) || /^(blob|data):/.test(r.request().url()) ? r.continue() : r.abort())
  await context.addInitScript(t => localStorage.setItem('ticketera-theme', t), theme)
  await context.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value) }, storage)
  const page = await context.newPage(); page.setDefaultTimeout(10000); page.rows = structuredClone(rows); page.bulkCalls = []; page.bulkFail = false; page.bulkDelay = 0; page.errors = []; page.on('pageerror', e => page.errors.push(e.message))
  await installVisualFixtures(page, fixture.url)
  for (const [path, data] of [['studios',studios], ['catalog_systems', [system, otherSystem]], ['catalog_subsystems', [subsystem]], ['portfolios', [portfolio, otherPortfolio]], ['portfolio_initiatives', [initiative, emptyInitiative]]])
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
    assert.doesNotMatch(text, /Sin producto|Sin subproducto|Sin proyecto específico|Producto no disponible|Subproducto no disponible|Proyecto no disponible/)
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
    }
    assert.deepEqual(page.errors, [])
  } finally { await page.context().close() }
})
if (STAGE !== 'before') test('Full metadata stays in detail: portfolio, project, INT/REQ, requester, area and administrative controls', async () => {
  const page = await open('light', 390)
  try {
    await page.locator('.project-card').first().click()
    const dialog=page.getByRole('dialog'); await dialog.waitFor()
    await dialog.getByText(rows[0].project_number,{exact:true}).waitFor()
    const text=await dialog.innerText()
    for(const value of [portfolio.name,initiative.name,system.name,rows[0].requests.requester_name,rows[0].requests.requester_area,rows[0].blocked_reason]) assert.ok(text.includes(value),value)
    assert.equal(await dialog.locator('#project-portfolio').inputValue(),portfolio.id)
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
      await page.getByText('Prioridad actualizada en 2 proyectos',{exact:true}).waitFor()
      assert.equal(page.bulkCalls.length,1)
      const priority=page.bulkCalls[0]
      assert.deepEqual(priority.p_project_ids,[rows[0].id,rows[1].id]); assert.equal(priority.p_action,'set_priority');assert.deepEqual(priority.p_payload,{priority:'high'})
      assert.match(priority.p_idempotency_key,/^[0-9a-f-]{36}$/)
      assert.equal(await page.locator('.project-card.is-selected').count(),0)
      assert.equal(await page.locator(`.project-card[data-ticket-id="${rows[0].id}"]`).getAttribute('data-priority'),'high')
      await select(); await pick()
      page.once('dialog',d=>d.accept())
      await page.getByRole('region',{name:'Acciones masivas'}).getByRole('button',{name:'Archivar',exact:true}).click()
      await page.getByText('2 proyectos archivados',{exact:true}).waitFor()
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
    await page.getByText('Prioridad actualizada en 1 proyecto',{exact:true}).waitFor()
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

if (STAGE !== 'before') for (const theme of ['light', 'dark']) test(`Product and project filters are independent, combine with administrative filters, search and clear (${theme})`, async () => {
  const page = await open(theme, 390)
  const filter = name => page.getByLabel(name, { exact: true })
  const ids = () => page.locator('.project-card').evaluateAll(els => els.map(el => el.dataset.ticketId))
  try {
    const labels = await page.locator('.board-filter-group .prio-select-label,.board-filter-group .toolbar-field > span').allTextContents()
    assert.deepEqual(labels.map(t => t.trim()), ['Prioridad','Estudio','Producto','Proyecto','Portafolio','Responsable'])
    assert.equal(await page.locator('.board-filter-group select:disabled').count(),0)
    assert.equal(await filter('Proyecto').locator(`option[value="${emptyInitiative.id}"]`).count(),1,'proyectos provienen del catálogo completo')
    await filter('Producto').selectOption(system.id); assert.deepEqual(await ids(),[rows[0].id,rows[3].id])
    await filter('Proyecto').selectOption(initiative.id); assert.deepEqual(await ids(),[rows[0].id])
    await filter('Producto').selectOption('all'); assert.deepEqual(await ids(),[rows[0].id,rows[1].id],'proyecto compartido por tickets de productos distintos')
    await filter('Producto').selectOption(otherSystem.id); assert.deepEqual(await ids(),[rows[1].id])
    await filter('Estudio').selectOption(studios[0].id)
    await page.getByText('Sin tickets con los filtros aplicados',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Limpiar filtros',exact:true}).last().click()
    assert.equal((await ids()).length,4)
    await filter('Producto').selectOption(system.id); await filter('Proyecto').selectOption(initiative.id)
    await filter('Estudio').selectOption(studios[0].id); await filter('Portafolio').selectOption(`p:${portfolio.id}`)
    await filter('Responsable').selectOption(STAFF['developer@simulado.invalid'].id)
    await page.locator('#board-priority-filter').click(); await page.getByRole('option',{name:'Medio',exact:true}).click()
    assert.deepEqual(await ids(),[rows[0].id])
    await page.locator('input[type=search]').fill('  beneficiarios  '); assert.deepEqual(await ids(),[rows[0].id])
    await page.getByRole('button',{name:'Seleccionar',exact:true}).click(); await page.locator('.project-card').click()
    await page.getByRole('region',{name:'Acciones masivas'}).waitFor()
    await page.getByRole('button',{name:'Limpiar filtros',exact:true}).click()
    for (const label of ['Producto','Proyecto','Estudio','Portafolio','Responsable']) assert.equal(await filter(label).inputValue(),'all')
    assert.equal(await page.locator('input[type=search]').inputValue(),'')
    assert.equal(await page.locator('.is-selected,[aria-label="Acciones masivas"]').count(),0)
    await page.getByRole('button',{name:'Seleccionar',exact:true}).waitFor()
    await filter('Responsable').selectOption(STAFF['developer@simulado.invalid'].id)
    await page.locator('input[type=search]').fill(subsystem.name)
    await page.getByRole('button',{name:'Limpiar filtros',exact:true}).last().click()
    assert.equal(await filter('Responsable').inputValue(),'all','la limpieza de la vista vacía también limpia responsable')
    assert.equal((await ids()).length,4)
    await page.locator('input[type=search]').fill(subsystem.name)
    assert.equal((await ids()).length,0,'no buscar en la clasificación histórica retirada')
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Historical project filter migrates without mixing portfolio; empty catalogs do not add empty controls', async () => {
  const page = await open('light',834,{storage:{kanban_portfolioFilter:`i:${initiative.id}`}})
  try {
    assert.equal(await page.getByLabel('Proyecto',{exact:true}).inputValue(),initiative.id)
    assert.equal(await page.getByLabel('Portafolio',{exact:true}).inputValue(),'all')
    assert.equal(await page.locator('.project-card').count(),2)
    assert.equal(await page.evaluate(()=>localStorage.getItem('kanban_projectFilter')),initiative.id)
  } finally {await page.context().close()}
  const empty = await open('dark',320,{emptyCatalog:true})
  try {
    for(const name of ['Producto','Proyecto','Portafolio','Estudio']) assert.equal(await empty.getByLabel(name,{exact:true}).count(),0)
    assert.equal(await empty.locator('.board-filter-group select:disabled').count(),0)
    assert.equal(await empty.locator('.card-hierarchy').count(),0)
    assert.deepEqual(empty.errors,[])
  } finally {await empty.context().close()}
})

if (STAGE !== 'before') test('Project filter applies to Table, Gantt, Roadmap and completed/archived; detail and CSV have no removed dimension', async () => {
  const page = await open('light',834)
  try {
    await page.getByLabel('Proyecto',{exact:true}).selectOption(initiative.id)
    await page.getByRole('button',{name:'Tabla',exact:true}).click()
    await page.locator('.data-view tbody tr').first().waitFor()
    assert.equal(await page.locator('.data-view tbody tr').count(),2)
    assert.doesNotMatch(await page.locator('main').innerText(),/Subproducto|Sin subproducto/)
    const download = page.waitForEvent('download'); await page.getByRole('button',{name:'Exportar CSV',exact:true}).click()
    const csv=readFileSync(await (await download).path(),'utf8')
    assert.match(csv,/Producto/); assert.match(csv,/Proyecto/); assert.match(csv,/Portafolio/)
    assert.ok(csv.includes(system.name)&&csv.includes(otherSystem.name)&&csv.includes(initiative.name))
    assert.ok(!csv.includes(subsystem.name)); assert.doesNotMatch(csv,/Subproducto|Sin subproducto/)
    await capture(page,'table-hierarchy',{theme:'light',width:834,view:'table'})
    for(const view of ['Gantt','Roadmap']) {
      await page.getByRole('button',{name:view,exact:true}).click()
      await page.locator(view === 'Gantt' ? '.gantt-ticket' : '.roadmap-quarter').first().waitFor()
      assert.doesNotMatch(await page.locator('main').innerText(),/Subproducto|Sin subproducto/)
      assert.ok(!(await page.locator('main').innerText()).includes(subsystem.name))
    }
    await page.getByRole('button',{name:'Kanban',exact:true}).click()
    await page.locator('.project-card').first().click()
    const detail=page.getByRole('dialog'); await detail.waitFor()
    await detail.getByText(system.name,{exact:true}).first().waitFor()
    assert.doesNotMatch(await detail.innerText(),/Subproducto|Sin subproducto/)
    assert.ok(!(await detail.innerText()).includes(subsystem.name))
    assert.equal(await detail.locator('.ticket-hierarchy .card-tag-portfolio').count(),0)
    await detail.getByRole('button',{name:'Editar',exact:true}).click()
    assert.equal(await detail.locator('[id*=subsystem]').count(),0)
    await detail.getByRole('button',{name:'Cerrar',exact:true}).first().click()
    for(const state of ['Completados','Archivados']) {
      await page.getByRole('button',{name:state,exact:true}).click()
      await page.locator('.project-list-card').first().waitFor()
      assert.equal(await page.locator('.project-list-card').count(),2)
      assert.equal(await page.getByLabel('Proyecto',{exact:true}).inputValue(),initiative.id)
    }
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})

if (STAGE !== 'before') test('Internal create form classifies by product and real operational project without a historical selector', async () => {
  const page=await open('dark',390)
  try {
    await page.getByRole('button',{name:'Nuevo ticket',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'Nuevo ticket'}); await dialog.waitFor()
    await dialog.locator('#nt-system').selectOption(system.id)
    await dialog.locator('#nt-portfolio').selectOption(portfolio.id)
    await dialog.locator('#nt-project').selectOption(initiative.id)
    assert.equal(await dialog.locator('#nt-subsystem,[id*=subproduct]').count(),0)
    assert.doesNotMatch(await dialog.innerText(),/Subproducto|Sin subproducto/)
    assert.equal(await dialog.locator('#nt-system').inputValue(),system.id)
    assert.equal(await dialog.locator('#nt-project').inputValue(),initiative.id)
    await dialog.locator('#nt-system').scrollIntoViewIfNeeded()
    await capture(page,'create-hierarchy',{theme:'dark',width:390,view:'internal-create'})
    await dialog.locator('#nt-project').scrollIntoViewIfNeeded()
    await capture(page,'create-project',{theme:'dark',width:390,view:'internal-create-project'})
    assert.deepEqual(page.errors,[])
  } finally {await page.context().close()}
})
