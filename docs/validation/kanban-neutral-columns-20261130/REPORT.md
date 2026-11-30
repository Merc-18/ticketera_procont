# Kanban — cuerpo de columna neutro (30/11/2026)

- **Ejecutor:** Claude Code, 30/11/2026. Base: `main` `201ad3fa469719e473464a040a161ed4cc7c99a4`.
- **Entorno:** WSL2 local, Node 26.8.2, Chromium real (playwright-core 1.62.1), Vite. Supabase **sustituido por fixtures sintéticas locales**; sin datos de producción.

## Cambio

`src/index.css`, solo el fondo de `.board-column` (el cuerpo `.board-column-body` es transparente y lo hereda):

| Tema | Antes | Ahora |
|---|---|---|
| Claro | `color-mix(var(--stage) 6%, var(--p-alt))`: un tinte distinto por fase | `#FFFFFF` en todas las fases |
| Oscuro | `color-mix(var(--stage) 5%, var(--p-alt))` | `var(--p-alt)` = `#0F141C`, superficie neutra sin tinte, un escalón por debajo de la tarjeta (`#1A2230`) |

Además se actualizó el comentario descriptivo de `BoardColumn.tsx`.

**Sin cambios:**
- el encabezado, que tiene su propio fondo teñido por la fase, con su borde inferior, título, icono, contadores e indicador de bloqueo;
- el borde de la columna y el acento superior de 3 px;
- el resaltado de arrastre (`.is-over`), que es una respuesta temporal del drag and drop y no un fondo en reposo;
- las tarjetas, la paleta personal, las prioridades, el bloqueo, los espaciados, las dimensiones y la lógica.

## Verificación

**Suite nueva `tests/ui/kanban-neutral-columns.ui.test.mjs`** (claro y oscuro; 320, 390, 834 y 1440 px; las ocho fases):
- **Referencia de los encabezados:** en la base (`KANBAN_STAGE=before`, worktree temporal de `201ad3f`) se registran los estilos calculados de los 8 encabezados en `headers-before.json`: fondo, color, borde inferior, paddings, alto, título (color, tamaño, peso, tracking), icono, contador (color, fondo, borde, alto, tamaño) y la columna (borde, sombra/acento, ancho, radio).
- **Comparación tras el cambio:** los estilos son **idénticos** a la referencia en ambos temas (`deepEqual`).
- **Cuerpos neutros:** las 8 columnas tienen `rgb(255, 255, 255)` en claro y `rgb(15, 20, 28)` en oscuro, en los cuatro anchos.
- **Tarjetas:** las tarjetas con color personal conservan un tinte distinto del fondo y todas mantienen un borde visible.
- **Página:** sin scroll horizontal y con 0 errores JS.

| Suite | Resultado | Archivo |
|---|---|---|
| Kanban neutro, base (referencia y capturas «antes») | 2/2 PASS | `kanban-neutral-before-results.txt` |
| Kanban neutro, después | **2/2 PASS** | `kanban-neutral-results.txt` |
| Node | **221/221 PASS** | `node-results.txt` |
| UI Chromium completa | **202 PASS / 0 FAIL / 6 SKIP** (los mismos 6 históricos de presupuesto/carga; no cuentan como aprobados) | `ui-results.txt` |
| `tsc` y `vite build` | PASS | `build-results.txt` |

## Capturas (`screenshots/`)

Para cada tema y ancho (`before-*` / `after-*`, `{light|dark}-{320|390|834|1440}`):
- la vista inicial;
- `-tablero`: la página desplazada hasta las columnas;
- `-1440-fases-finales`: el tablero desplazado en horizontal, con Code Review, Testing, Deploy y Done.

Entre las dos capturas de 1440 px se ven las 8 fases. Las tarjetas usan cuatro colores personales (Índigo, Cian, Azul Procont y Grafito), además de tarjetas sin responsable y una bloqueada.

Inspección visual:
- **Encabezados:** conservan su tinte por fase en ambos temas.
- **Antes:** el cuerpo heredaba un tinte por fase (verdoso en Done, azulado en Analysis…) que competía con el tinte personal de las tarjetas.
- **Después, modo claro:** sobre blanco, el tinte personal y la franja lateral de cada tarjeta se leen sin interferencia. Las tarjetas sin color personal (blancas) siguen delimitadas por su borde y su sombra.
- **Después, modo oscuro:** la tarjeta (`#1A2230`) queda un escalón por encima del cuerpo (`#0F141C`).
- **Sin cambios:** prioridad, bloqueo y textos.

## Autoevaluación (1–10)

| Criterio | Nota | Justificación |
|---|---|---|
| Protagonismo de las tarjetas | 9 | Se elimina el fondo competidor y los colores personales son ahora el único color del cuerpo. Las tarjetas sin color personal, blancas sobre blanco en claro, dependen del borde y la sombra existentes: correcto, pero más sobrio. |
| Fidelidad de los encabezados | 10 | La comparación de estilos calculados con la base es idéntica en las 8 fases y ambos temas. |
| Consistencia claro/oscuro | 9 | Fondo neutro en ambos temas y jerarquía página → cuerpo → tarjeta coherente en oscuro. |
| Contraste | 9 | Textos de tarjeta sin cambios. En claro, el borde de la tarjeta sobre `#FFFFFF` es el `--line` existente. |
| Alcance | 10 | Una propiedad (claro y oscuro) más un comentario; ningún otro estilo, componente ni dato. |

## Limitaciones

No se verificó en producción con perfiles internos reales (pendiente 1 de CLAUDE.md). Las capturas usan datos sintéticos.
