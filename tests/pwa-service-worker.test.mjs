// Política de Cache Storage del Service Worker (PWA-01): solo estáticos públicos del propio origen.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8')
const self = { location: { href: 'https://ticketera-procont.vercel.app/sw.js', origin: 'https://ticketera-procont.vercel.app' }, addEventListener() {} }
vm.runInNewContext(source, { self, URL, caches: {}, fetch() {}, Request: class {}, Response: {} })
const cacheable = (url, method = 'GET') => self.__ticketeraCacheable({ url, method }, self.location.origin)
const O = self.location.origin

test('Se guardan solo estáticos públicos del propio origen', () => {
  for (const path of ['/assets/index-BqRJ1hlx.js', '/assets/index-DNAEymcZ.css', '/assets/motion/motion.css', '/fonts/host-grotesk.woff2',
    '/brand/procont-logo.png', '/icons/icon-192.png', '/manifest.webmanifest']) assert.equal(cacheable(O + path), true, path)
})

test('Nunca se guardan datos, credenciales, documentos ni rutas sensibles', () => {
  const denied = [
    'https://xsxdpaiivklqeudgqoqf.supabase.co/rest/v1/projects?select=*',
    'https://xsxdpaiivklqeudgqoqf.supabase.co/auth/v1/token?grant_type=password',
    'https://xsxdpaiivklqeudgqoqf.supabase.co/storage/v1/object/sign/request-attachments/x.pdf',
    'https://xsxdpaiivklqeudgqoqf.supabase.co/realtime/v1/websocket',
    'https://fonts.gstatic.com/s/x.woff2',
    O + '/', O + '/index.html', O + '/cliente/acceso/token-secreto', O + '/portal', O + '/sw.js',
    O + '/assets/index-BqRJ1hlx.js?token=abc', O + '/rest/v1/projects', O + '/assets/../rest/v1',
  ]
  for (const url of denied) assert.equal(cacheable(url), false, url)
  assert.equal(cacheable(O + '/assets/index-BqRJ1hlx.js', 'POST'), false, 'solo GET')
})

test('La caché se nombra por versión y el HTML se guarda solo como shell público', () => {
  assert.match(source, /const VERSION = '__SW_VERSION__'/, 'el build sella la versión dentro del archivo')
  assert.match(source, /const CACHE = PREFIX \+ VERSION \+ '-' \+ BUILD_ID/, 'identidad por contenido, no solo por minuto')
  assert.match(source, /request\.mode === 'navigate'[\s\S]*caches\.match\(SHELL/)
  assert.doesNotMatch(source, /cache\.put\(request[\s\S]{0,40}navigate/)
  assert.doesNotMatch(source, /skipWaiting\(\)[\s\S]{0,30}install/, 'la versión nueva espera a la persona')
})

test('Precarga del build y SW de retiro', () => {
  assert.match(source, /const BUILD_ASSETS = \/\*__SW_ASSETS__\*\/\[\]/, 'el build inyecta la lista de /assets')
  const retire = readFileSync(new URL('../scripts/pwa-rollback/sw.js', import.meta.url), 'utf8')
  assert.doesNotMatch(retire, /addEventListener\('fetch'/, 'el SW de retiro no sirve nada desde caché')
  assert.match(retire, /registration\.unregister\(\)/); assert.match(retire, /startsWith\('ticketera-'\)/)
  assert.doesNotMatch(retire, /location\.reload|navigate\(/, 'no recarga ni navega pestañas')
})

test('La identidad del build cambia con los bytes de archivos públicos de nombre fijo y coincide con la precarga', async () => {
  const { buildId, FIXED_PRECACHE } = await import('../scripts/pwa-build-id.mjs')
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join, dirname } = await import('node:path')
  const dir = mkdtempSync(join(tmpdir(), 'pwa-id-'))
  try {
    const assets = ['/assets/index-abc.js', '/assets/motion/motion.css']
    for (const path of ['index.html', ...FIXED_PRECACHE, ...assets.map(a => a.slice(1))]) {
      mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), 'v1 ' + path)
    }
    const first = buildId(dir, assets)
    assert.match(first, /^[0-9a-f]{8}$/)
    assert.equal(buildId(dir, assets), first, 'determinista')
    writeFileSync(join(dir, 'assets/motion/motion.css'), 'v2 cambia solo el contenido')
    const second = buildId(dir, assets)
    assert.notEqual(second, first, 'un archivo de /assets sin hash en el nombre cambia la identidad')
    writeFileSync(join(dir, 'manifest.webmanifest'), 'v2')
    const third = buildId(dir, assets)
    assert.notEqual(third, second, 'un archivo público fijo cambia la identidad')
    writeFileSync(join(dir, 'fonts/jetbrains-mono.woff2'), 'fuente cacheable no precargada')
    const fourth = buildId(dir, assets)
    assert.notEqual(fourth, third, 'una fuente pública cacheable aunque no se precargue cambia la identidad')
    writeFileSync(join(dir, 'icons/icon-maskable-512.png'), 'icono maskable')
    assert.notEqual(buildId(dir, assets), fourth, 'un icono público cacheable cambia la identidad')
  } finally { rmSync(dir, { recursive: true, force: true }) }
  for (const path of FIXED_PRECACHE) assert.ok(source.includes(`'/${path}'`), `PRECACHE de sw.js incluye /${path}`)
})

test('Activación: si una pestaña no responde no se borra ninguna caché anterior', () => {
  assert.match(source, /const keep = new Set\(silent \? others : \[\]\)/)
})

test('Editores en línea de catálogos y áreas marcados como cambios sin guardar', () => {
  const pwa = readFileSync(new URL('../src/lib/pwa.ts', import.meta.url), 'utf8')
  assert.match(pwa, /closest\('form, \[role="dialog"\], dialog, \[data-unsaved-edit\]'\)/)
  assert.match(readFileSync(new URL('../src/components/admin/CatalogsPanel.tsx', import.meta.url), 'utf8'), /data-unsaved-edit=\{editing \|\| undefined\}/)
  assert.match(readFileSync(new URL('../src/components/admin/AreasPanel.tsx', import.meta.url), 'utf8'), /<input data-unsaved-edit value=\{editName\}/)
})
