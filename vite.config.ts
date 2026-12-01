import { defineConfig, type Plugin } from 'vite'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { formatBuildVersion } from './src/lib/build-version'

// Versión de la compilación (AAAAMMDDHHmm, America/Lima), fijada al iniciar el build.
// TICKETERA_BUILD_VERSION solo lo usan las pruebas de actualización PWA para compilar dos versiones seguidas.
const override = process.env.TICKETERA_BUILD_VERSION
if (override && !/^\d{12}$/.test(override)) throw new Error(`TICKETERA_BUILD_VERSION inválida: ${override}`)
const BUILD_VERSION = override || formatBuildVersion(new Date())

// PWA-01: sella la versión dentro de dist/sw.js para que cada despliegue cambie sus bytes y las pestañas abiertas
// detecten la actualización (el navegador compara el contenido del Service Worker).
const stampServiceWorker = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'ticketera-sw-version', apply: 'build',
    configResolved(config) { outDir = resolve(config.root, config.build.outDir) },
    closeBundle() {
      const file = join(outDir, 'sw.js')
      const source = readFileSync(file, 'utf8')
      if (!source.includes('__SW_VERSION__')) throw new Error('sw.js sin marcador de versión')
      writeFileSync(file, source.replaceAll('__SW_VERSION__', BUILD_VERSION))
    },
  }
}

export default defineConfig({
  plugins: [react(), stampServiceWorker()],
  define: {
    __BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
  },
  server: {
    port: 5173,
    host: true
  }
})
