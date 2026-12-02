import { defineConfig, type Plugin } from 'vite'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import react from '@vitejs/plugin-react'
import { formatBuildVersion } from './src/lib/build-version'
import { buildId } from './scripts/pwa-build-id.mjs'

// Versión de la compilación (AAAAMMDDHHmm, America/Lima), fijada al iniciar el build.
// TICKETERA_BUILD_VERSION solo lo usan las pruebas de actualización PWA para compilar dos versiones seguidas.
const override = process.env.TICKETERA_BUILD_VERSION
if (override && !/^\d{12}$/.test(override)) throw new Error(`TICKETERA_BUILD_VERSION inválida: ${override}`)
const BUILD_VERSION = override || formatBuildVersion(new Date())

// PWA-01: sella la versión dentro de dist/sw.js para que cada despliegue cambie sus bytes y las pestañas abiertas
// detecten la actualización (el navegador compara el contenido del Service Worker).
// Rollback de emergencia de la PWA (ver docs/validation/pwa-01-20261201/ROLLBACK.md): con TICKETERA_PWA_ROLLBACK=1 el
// build publica el SW de retiro y la app no registra ninguno (se da de baja y borra sus cachés).
const PWA_ROLLBACK = process.env.TICKETERA_PWA_ROLLBACK === '1'

/** Escribe dist/sw.js: versión del build y lista completa de /assets para precarga (arranque sin red desde la primera
 * instalación). Con rollback, copia el SW de retiro. */
const stampServiceWorker = (): Plugin => {
  let outDir = 'dist'
  let root = process.cwd()
  return {
    name: 'ticketera-sw-version', apply: 'build',
    configResolved(config) { root = config.root; outDir = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const file = join(outDir, 'sw.js')
      if (PWA_ROLLBACK) { writeFileSync(file, readFileSync(resolve(root, 'scripts/pwa-rollback/sw.js'))); return }
      const source = readFileSync(file, 'utf8')
      if (!source.includes('__SW_VERSION__')) throw new Error('sw.js sin marcador de versión')
      if (!source.includes('/*__SW_ASSETS__*/[]')) throw new Error('sw.js sin marcador de recursos')
      // Todo lo publicado en /assets: fragmentos del bundle y archivos copiados de public/assets (p. ej. la capa de
      // movimiento que index.html carga), con las mismas extensiones que la lista permitida del SW.
      const assetsDir = join(outDir, 'assets')
      const assets = existsSync(assetsDir) ? readdirSync(assetsDir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && /\.(?:js|css|woff2?|png|svg|webp|jpg)$/.test(entry.name))
        .map(entry => '/' + relative(outDir, join((entry as { parentPath?: string; path?: string }).parentPath ?? (entry as { path?: string }).path ?? assetsDir, entry.name)).split(sep).join('/')).sort() : []
      if (!assets.length) throw new Error('build sin recursos para precargar')
      if (!source.includes('__SW_ID__')) throw new Error('sw.js sin marcador de identidad')
      // Identidad por contenido: bytes de TODO lo que se precarga (HTML, /assets, incluidos los archivos públicos de nombre
      // fijo como la capa de movimiento, manifest, iconos, logotipo y fuente). Cualquier cambio publica un SW distinto.
      const id = buildId(outDir, assets)
      writeFileSync(file, source.replaceAll('__SW_VERSION__', BUILD_VERSION).replace('__SW_ID__', id).replace('/*__SW_ASSETS__*/[]', JSON.stringify(assets)))
    },
  }
}

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  define: {
    __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
    __PWA_ENABLED__: JSON.stringify(!PWA_ROLLBACK),
  },
  server: {
    port: 5173,
    host: true
  }
})
