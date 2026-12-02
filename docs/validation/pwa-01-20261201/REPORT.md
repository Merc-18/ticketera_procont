# PWA-01: primera versión instalable de Ticketera Procont

## Cierre técnico (02/12/2026)

- **Código definitivo:** `aa21f2f` (`ed9beac` → `36bd856` → `7f729f7` → `b6e7a28` → `b162dae` → `3366f89` → `aa21f2f`, sobre `main` `bed1ee6`). Los commits posteriores solo añaden documentación y evidencias. PR #17 sin fusionar ni publicar en producción.
- **Vercel Preview (CLI, sin `--prod`):** `https://ticketera-procont-nkukol7r6-merc-18s-projects.vercel.app`, despliegue `dpl_E38wp8fnBdxymAPS5VzVsvW3P2J3`, `target=preview`, **READY**. Se desplegó desde un `git archive` limpio de `aa21f2f` (metadatos `commitSha` y `branch`). Comprobado con `vercel curl`:
  - `/`, `/portal`, el manifest, los tres iconos, el logotipo y la fuente devuelven 200 con su tipo correcto.
  - `sw.js` sirve `no-cache, no-store, must-revalidate`, está sellado (versión `202612021553`, identidad `049f6651`, 53 recursos, sin marcadores) e incluye el script de entrada que referencia el HTML servido.
- **Bloqueo para las pruebas físicas:** la preview está detrás de la **Protección de despliegues de Vercel**. Sin sesión de Vercel, todas las rutas responden 302 hacia el inicio de sesión. Además, el manifest se pide sin credenciales, así que la instalación puede fallar incluso con sesión. No se cambió la configuración del proyecto.
- **Restricciones respetadas:** sin cambios en Supabase, migraciones, datos, `vercel.json`, variables de entorno, dominios ni producción. Sin dependencias nuevas.

### Qué cambió respecto a `ed9beac`

| Área | Cambio |
|---|---|
| Precarga | `dist/sw.js` precarga **todo** `/assets`: fragmentos del bundle y `public/assets/motion/*` (la capa de movimiento que `index.html` carga y antes no se precargaba). La app arranca y navega sin red desde la primera instalación. |
| Identidad | La caché se llama `ticketera-static-<versión>-<hash>`. El hash se calcula con los **bytes** de todo lo que el SW puede servir: HTML, `/assets`, manifest, iconos, logotipo y fuentes (`scripts/pwa-build-id.mjs`). Dos builds del mismo minuto con cualquier diferencia no comparten caché. La activación silenciosa compara el script de entrada (nombre con hash de contenido), no la versión visible. |
| Retención | Al activarse, el SW pregunta a cada pestaña abierta qué script ejecuta (`GET_ENTRY`, máx. 1 s) y conserva las cachés que aún usa alguna. Si alguna pestaña no responde (p. ej. congelada en el móvil), no borra ninguna. Las demás se eliminan. |
| Multipestaña | Solo recarga la pestaña que pulsa **Actualizar**. Las demás no se recargan: avisan «Ticketera se actualizó en otra pestaña…» con **Recargar** y siguen cargando su código desde su caché. |
| Bloqueos | No se recarga con una operación de tarjetas pendiente, con escrituras en curso (hasta recibir el cuerpo completo más 250 ms) ni con un formulario, un diálogo o una fila de catálogos o áreas editada (`data-unsaved-edit`). Un envío fallido mantiene el bloqueo; solo cerrar o restablecer el formulario lo retira. Cada bloqueo muestra su motivo. |
| Rollback | `TICKETERA_PWA_ROLLBACK=1` publica el SW de retiro (`scripts/pwa-rollback/sw.js`). Ese SW toma el control, borra las cachés `ticketera-*` en dos pasadas y se da de baja, sin recargar pestañas. La página solo hace `unregister()` de respaldo si el SW activo es el de retiro. Si `/sw.js` falla o aún sirve el SW anterior, el retiro queda pendiente y se reintenta (al volver la red, al mostrarse la pestaña y cada minuto). Detalle en [ROLLBACK.md](ROLLBACK.md). |
| Táctil | Botón de actualizar de 44 px. Los avisos quedan bajo los diálogos (z-index 45) y nunca tapan sus botones. |

### Revisión independiente (Codex CLI 0.172.0, solo lectura)

1. **Primera revisión** (`36bd856`): 5 hallazgos de severidad media, sin ninguna fuga de datos. Todos se corrigieron en `7f729f7`, cada uno con su prueba de regresión:
   - envío fallido que retiraba la protección del formulario;
   - escrituras que dejaban de contar al recibir las cabeceras;
   - cachés de pestañas antiguas borradas tras dos actualizaciones;
   - SW anterior al mando durante el rollback;
   - builds del mismo minuto con la misma identidad.
2. **Segunda revisión** (`7f729f7`): resueltos el 1 y el 2. El 3, el 4 y el 5 quedaban parcialmente abiertos. Se corrigieron en `b6e7a28`.
3. **Tercera revisión** (`b6e7a28`): resueltos el 3 y el 4. Hallazgos nuevos:
   - el 5, incompleto (fuentes e iconos públicos no precargados);
   - `unregister()` tras un `update()` sin el SW de retiro;
   - avisos por encima de los diálogos;
   - prueba de caché truncada a 200 000 caracteres.

   Corregidos en `b162dae`. Al inspeccionar el cuerpo completo apareció la URL de Supabase dentro del bundle: es configuración pública (`VITE_SUPABASE_URL`). La prueba excluye ahora las respuestas de Supabase por origen y sigue buscando tokens, emails y títulos. Codex lo validó.
4. **Cuarta revisión** (`b162dae`): todo resuelto. Hallazgo nuevo en la prueba: el clic en «Actualizar» quedaba bloqueado por el diálogo. Corregido en `3366f89`: la prueba comprueba que el diálogo cubre el aviso y verifica el bloqueo con un clic programático.
5. **Quinta revisión** (`3366f89`): la edición en línea de catálogos y áreas no bloqueaba la actualización. Corregido en `aa21f2f`.
6. **Sexta revisión** (`aa21f2f`): **todo resuelto, sin hallazgos nuevos de severidad media o alta**, y ningún otro editor sin proteger.

Salidas completas: `results-20261202/codex-review-*.txt`.

### Pruebas finales sobre `aa21f2f` (regresión integral única del código definitivo)

| Suite | Resultado | Evidencia |
|---|---|---|
| Node (`tests/*.test.mjs`, integración) | **237/237 PASS** | `results-20261202/definitive-node-results.txt` |
| PWA en Chromium (`tests/ui/pwa.ui.test.mjs`, builds de producción reales) | **24/24 PASS**, dentro de la suite completa | `results-20261202/definitive-ui-full-results.txt` |
| UI Chromium completa | **247 pruebas: 241 PASS / 0 FAIL / 6 SKIP**. Los 6 SKIP son los históricos de UX: no cuentan como aprobados y ninguno se añadió. | `results-20261202/definitive-ui-full-results.txt` |
| `tsc` y `vite build` | PASS | `results-20261202/definitive-build-results.txt` |
| `compact-ticket-cards`, fallo intermitente del 01/12 | Era una carrera de la prueba (leía el detalle antes de que llegaran los catálogos), no de PWA-01. Ahora espera cada valor. 10/10 repetida y PASS en la suite completa. | `results-20261202/compact-ticket-cards-repeat.txt` |

Ejecuciones intermedias conservadas:
- `7f729f7` (`final-*`): Node 234, UI 237/0/6, PWA 20/20 ×3.
- `b6e7a28`: UI 239/0/6. Su archivo lo sobrescribió la ejecución siguiente; el dato consta solo en este informe.
- `b162dae`: **1 FAIL**, la prueba de actualización bloqueada por el diálogo (`b162dae-ui-full-results-1FAIL.txt`).
- `3366f89`: Node 236, UI 241/0/6.

Pruebas PWA nuevas desde `ed9beac`:
- precarga completa;
- pestaña congelada que no responde;
- rollback con `/sw.js` caído o sin cambiar;
- aviso bajo un diálogo;
- edición en línea;
- tres versiones seguidas;
- pestaña antigua durante dos actualizaciones;
- dos pestañas;
- dos builds del mismo minuto;
- escritura con el cuerpo pendiente;
- formulario con un envío fallido;
- rollback por actualización y por navegación.

Las evidencias de `ed9beac` (01/12) se conservan sin cambios.

### Pruebas físicas

**Pendientes:** Android/Chrome e iPhone/Safari, según [PHYSICAL_TESTS.md](PHYSICAL_TESTS.md). No se declaran aprobadas hasta recibir evidencias de ambos dispositivos. La preview usa el **Supabase de producción** (mismas variables `VITE_SUPABASE_*` que Production), así que todas las pruebas son de solo lectura.

### Limitaciones restantes

- Iconos reescalados desde un logotipo de 225 px. Queda pendiente uno vectorial o de alta resolución.
- La precarga descarga unos 1,3 MB la primera vez (el bundle completo, incluido Planner).
- Una pestaña con código anterior que siga abierta tras un **rollback** queda como antes de la PWA: los fragmentos que no haya cargado ya no existen en el servidor y debe recargarse.
- `tsconfig.node.json` ya daba dos errores antes de PWA-01 (`replaceAll` y la inclusión de `build-version`). No forma parte de `npm run build`.

---

## Entrega inicial (01/12/2026, histórico)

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
