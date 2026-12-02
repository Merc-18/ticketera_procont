// PWA-01: identidad por contenido del Service Worker (la usa vite.config.ts al sellar dist/sw.js).
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Archivos públicos de nombre fijo que el SW precarga además de /assets (deben coincidir con PRECACHE de public/sw.js). */
export const FIXED_PRECACHE = ['manifest.webmanifest', 'brand/procont-logo.png', 'fonts/host-grotesk.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']

// Carpetas públicas cuyos archivos el SW puede guardar en ejecución (lista permitida STATIC_PATH de public/sw.js).
const RUNTIME_DIRS = [['fonts', /\.woff2$/], ['brand', /\.png$/], ['icons', /\.png$/]]

/** Hash de los BYTES de todo lo que el SW puede servir desde caché: HTML, archivos fijos precargados, cada archivo de
 * /assets (incluidos los públicos sin hash en el nombre, como la capa de movimiento) y cualquier fuente, logotipo o icono
 * público aunque no se precargue (p. ej. JetBrains Mono o los iconos maskable). Cualquier cambio da otra identidad. */
export function buildId(outDir, assets) {
  const runtime = RUNTIME_DIRS.flatMap(([dir, pattern]) => existsSync(join(outDir, dir))
    ? readdirSync(join(outDir, dir)).filter(name => pattern.test(name)).map(name => `${dir}/${name}`) : [])
  const paths = [...new Set(['index.html', ...FIXED_PRECACHE, ...runtime, ...assets.map(asset => asset.replace(/^\//, ''))])].sort()
  const hash = createHash('sha256')
  for (const path of paths) {
    const bytes = readFileSync(join(outDir, path))
    hash.update(`${path}\0${bytes.length}\0`).update(bytes)
  }
  return hash.digest('hex').slice(0, 8)
}
