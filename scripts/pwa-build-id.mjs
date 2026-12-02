// PWA-01: identidad por contenido del Service Worker (la usa vite.config.ts al sellar dist/sw.js).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Archivos públicos de nombre fijo que el SW precarga además de /assets (deben coincidir con PRECACHE de public/sw.js). */
export const FIXED_PRECACHE = ['manifest.webmanifest', 'brand/procont-logo.png', 'fonts/host-grotesk.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']

/** Hash de los BYTES de todo lo precargado (HTML, archivos fijos y cada archivo de /assets, incluidos los públicos sin
 * hash en el nombre, como la capa de movimiento): cualquier cambio de contenido produce otra identidad. */
export function buildId(outDir, assets) {
  const hash = createHash('sha256')
  for (const path of ['index.html', ...FIXED_PRECACHE, ...assets.map(asset => asset.replace(/^\//, ''))]) {
    const bytes = readFileSync(join(outDir, path))
    hash.update(`${path}\0${bytes.length}\0`).update(bytes)
  }
  return hash.digest('hex').slice(0, 8)
}
