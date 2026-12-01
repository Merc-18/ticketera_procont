# PWA-01: primera versión instalable de Ticketera Procont

- **Autor:** Claude Code. **Fecha:** 01/12/2026 16:45, hora de Perú. **Base:** `main` `bed1ee6`. **Rama:** `feat/pwa-01-20261201` (única).
- **Restricciones:** sin cambios de Supabase ni de datos, sin dependencias nuevas, sin sincronización offline ni push. PR sin fusionar ni desplegar (preview de Vercel desactivada para esta rama en `vercel.json`).

## Implementación

| Pieza | Detalle |
|---|---|
| Manifest | `public/manifest.webmanifest`: `standalone`, `start_url` y `scope` en `/`, color de marca `#01257b`, iconos 192/512 (`any`) y 192/512 `maskable` con zona segura del 80 %. |
| Iconos | `public/icons/*`, generados con `scripts/generate_pwa_icons.py` desde el logotipo oficial `public/brand/procont-logo.png` (225 px, copia de procontbusiness.com) e `apple-touch-icon` de 180 px. |
| Service Worker | `public/sw.js`, sin dependencias. **Lista permitida:** solo estáticos públicos del propio origen (`/assets`, `/fonts`, `/brand`, `/icons`, el manifest) y el HTML público como shell `/`. Nunca intercepta otros orígenes (Supabase REST/Auth/Storage/Realtime), métodos distintos de GET, URLs con parámetros ni respuestas de navegación (no guarda enlaces con token). La caché se nombra por versión y se eliminan las anteriores. |
| Versión | Un plugin en línea de `vite.config.ts` sella la versión del build dentro de `dist/sw.js`: cada despliegue cambia sus bytes y las pestañas abiertas detectan la actualización. |
| Actualización segura | `src/lib/pwa.ts`. **Pestaña abierta durante un despliegue:** aviso «Hay una nueva versión…» con «Actualizar»; nunca recarga sola y se bloquea si hay una operación de tarjetas pendiente. **Carga nueva** (la página ya ejecuta el código nuevo): activación silenciosa, sin recarga. Comprobación al volver a la pestaña y cada 30 min. |
| Conexión | Aviso «Sin conexión…» y «Conexión recuperada» (`role=status`). Reserva su altura al pie para no tapar controles. |
| Instalación discreta | Una fila propia sobre el pie de versión, que conserva su texto exacto. Botón nativo en Windows/Android/Chromium (`beforeinstallprompt`) e instrucciones en iOS/iPadOS. Se puede ocultar (recordado en el dispositivo) y no aparece en standalone. |
| Móvil | `viewport-fit=cover` e `interactive-widget=resizes-content`; áreas seguras en standalone (cabeceras, pie, diálogos); `dvh` en diálogos; `touch-action: manipulation`; 16 px en campos solo en iOS (evita el zoom); controles de 44 px. La skill `mobile-native` no está disponible en esta sesión: se aplicaron sus criterios manualmente. |
| Vercel | `sw.js` con `Cache-Control: no-cache, no-store` y manifest con su `Content-Type`. |

## Pruebas

**Todas son de emulación en Chromium de escritorio o de Node. Ninguna se hizo en dispositivos físicos, Safari/iOS real, Windows instalado ni Android.**

| Suite | Resultado | Tipo |
|---|---|---|
| `tests/ui/pwa.ui.test.mjs`, sobre builds de **producción reales** (dos versiones) servidas por un servidor local y con Supabase simulado | **14/14 PASS** | Chromium (emulación) |
| ↳ Instalabilidad: `Page.getInstallabilityErrors` = [] con perfil persistente; manifest e iconos 200 | PASS | Emulación |
| ↳ Cache Storage con dos usuarios en el mismo navegador: una caché versionada, solo URLs estáticas del propio origen y sin tokens reales de sesión, emails ni títulos de tickets | PASS | Emulación |
| ↳ Desconexión: aviso, «Conexión recuperada» y recarga sin red con el shell en caché | PASS | Emulación |
| ↳ Actualización con pestaña abierta (aviso, bloqueo con operación pendiente, activación y limpieza) y en carga nueva (silenciosa) | PASS | Emulación |
| ↳ Instalación: botón nativo simulado, iOS (user agent de iPhone) y standalone (`navigator.standalone`) | PASS | Emulación |
| ↳ 320/390/834/1440 × claro/oscuro: sin desbordes, controles ≥ 44 px y capturas | PASS | Emulación |
| `tests/pwa-service-worker.test.mjs` (política de caché) | 3/3 PASS | Node |
| Node completa | **233/233 PASS** (`build-version` adaptada al override de pruebas) | Node |
| UI Chromium completa | 230 PASS / 1 FAIL / 6 SKIP. El FAIL (`compact-ticket-cards`, detalle) es **intermitente**: repetido 2 veces, 37/37. | Chromium |
| `tsc` y `vite build` (`dist/sw.js` sellado con la versión) | PASS | — |

Inspección visual: 8 capturas (`screenshots/pwa-*`) más actualización, desconexión e instalación. Tras la primera revisión se corrigió un solapamiento: el aviso tapaba la fila de instalación al final de la página.

## Autoevaluación UX/UI (1–10): 8

| Criterio | Nota | Justificación |
|---|---|---|
| Discreción | 9 | Sin banners invasivos. La instalación es una fila al pie que se puede ocultar, y los avisos solo aparecen cuando hacen falta. |
| Claridad | 8 | Mensajes concretos. El de desconexión explica qué pasa con los cambios. |
| Seguridad operativa | 9 | Nunca recarga sola y bloquea la actualización con una operación de tarjetas pendiente. |
| Móvil | 7 | Áreas seguras, teclado y 44 px aplicados, pero no verificados en dispositivos físicos. |
| Iconos | 7 | Oficiales, pero reescalados desde un original de 225 px: ligera suavidad en 512 px. |

## Pendientes reales

1. **Pruebas en dispositivos físicos** (instalación real, standalone, áreas seguras, teclado): Android/Chrome, iPhone/Safari y Windows/Edge o Chrome. Requieren una URL HTTPS: preview o producción.
2. **Logotipo vectorial o de alta resolución** oficial, para regenerar los iconos (`scripts/generate_pwa_icons.py`).
3. Al publicar, las personas que ya tengan la app abierta verán el aviso de la versión siguiente. La primera instalación del SW no requiere acción.
