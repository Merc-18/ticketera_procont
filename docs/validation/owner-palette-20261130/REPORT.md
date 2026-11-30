# Paleta de colores personales — refinamiento cromático (30/11/2026)

- **Ejecutor:** Claude Code, 30/11/2026. Base: `main` `390216b5f6db7472fb10df4c3ec7942b4ecef4ce`.
- **Entorno:** WSL2 local, Node 26.8.2, Chromium real (playwright-core 1.62.1), Vite. Supabase **sustituido por fixtures sintéticas locales**; sin datos de producción.
- **Alcance:** solo colores y nombres visibles de la paleta. Selector, tarjetas, tamaños, tipografía, espaciado, prioridades, estados, bloqueo, colores semánticos, backend, Supabase, RPC, RLS y datos **sin cambios**.

## Compatibilidad (sin migración ni reinicio de preferencias)

- **Almacenamiento:** las preferencias se guardan como identificadores de texto en `public.internal_card_preferences`, con el catálogo `app_private.internal_card_color_catalog` (M17). Desde M18, el servidor solo permite elegir 10 identificadores.
- **Decisión:** como añadir identificadores nuevos exigiría una migración, se **conservan los 10 identificadores ofrecidos** y solo cambia su correspondencia visual: `--owner` y `--owner-ink` en claro y oscuro en `src/index.css`, y la etiqueta en `src/lib/card-palette.ts`.
- **Efecto:** cada usuario mantiene su identificador y ve automáticamente el color nuevo.
- **Orden:** la lista se reordenó en el orden de la propuesta. Solo afecta a la presentación: el servidor valida por pertenencia, no por posición, y la prueba unitaria compara ambas listas como conjuntos.

| Identificador (sin cambios) | Antes | Ahora | Claro | Oscuro | Iniciales claro / oscuro |
|---|---|---|---|---|---|
| `azul` | Azul Procont | Azul Procont | `#1E3A8A` | `#4F8DF7` | blanco 10.4 / oscuro 5.5 |
| `celeste` | Celeste | Celeste | `#38BDF8` | `#74BDF9` | oscuro 8.3 / oscuro 8.8 |
| `celeste-oscuro` | Celeste intenso | Cian | `#0891B2` | `#22D3EE` | oscuro 4.9 / oscuro 9.9 |
| `pizarra-acero` | Pizarra acero | Azul petróleo | `#155E75` | `#2A8BA8` | blanco 7.3 / oscuro 4.6 |
| `dorado` | Dorado | Índigo | `#4F46E5` | `#6B5CF0` | blanco 6.3 / blanco 4.8 |
| `dorado-claro` | Dorado claro | Violeta | `#9B6BF2` | `#B69CFB` | oscuro 4.9 / oscuro 7.8 |
| `ambar` | Ámbar | Púrpura | `#A21CAF` | `#E879F9` | blanco 6.3 / oscuro 7.3 |
| `ambar-bronce` | Ámbar bronce | Fucsia | `#DB2777` | `#F472B6` | blanco 4.6 / oscuro 6.7 |
| `grafito` | Grafito | Grafito | `#475569` | `#CBD5E1` | blanco 7.6 / oscuro 12.0 |
| `pizarra` | Pizarra | Pizarra | `#94A3B8` | `#64748B` | oscuro 7.0 / blanco 4.8 |

Los 14 identificadores retirados (no ofrecidos desde M18) conservan su color para pintar asignaciones antiguas, igual que antes.

### Ajustes sobre los colores de referencia, justificados por la medición

| Color | Referencia | Publicado | Motivo |
|---|---|---|---|
| Violeta, claro | `#7C3AED` | `#9B6BF2` | Con `#7C3AED` frente a Índigo `#4F46E5`, ΔE00 era 6.5: casi iguales. Al aclarar el violeta sube a 16.3 y sigue lejos de Púrpura (19.2). |
| Variantes oscuras | — | `#4F8DF7`, `#74BDF9`, `#22D3EE`, `#2A8BA8`, `#6B5CF0`, `#B69CFB`, `#E879F9`, `#F472B6`, `#CBD5E1`, `#64748B` | Aclaradas para la superficie oscura `#1A2230`, con contraste de franja ≥ 3.3:1. Se eligieron maximizando el ΔE00 mínimo. |
| Grafito / Pizarra, oscuro | — | Invertidos | Grafito pasa a gris claro y Pizarra a gris medio, como en la paleta anterior, para que ninguno desaparezca sobre el fondo oscuro. |
| Celeste, oscuro | — | `#74BDF9` (primero se probó `#93C5FD`) | La inspección visual mostró que Celeste y Grafito se confundían (ΔE 14.0). El tono más saturado lo separa a 16.9. |

## Medición (`palette-metrics.py`, `palette-metrics.txt`)

ΔE00 = diferencia perceptual CIEDE2000 entre pares de colores puros (franja, avatar y muestra). El tinte es el fondo de tarjeta al 7 % en claro y al 8 % en oscuro.

| Paleta | ΔE00 mínimo, claro | ΔE00 mínimo, oscuro | Pares de tinte < 1.5, claro / oscuro |
|---|---|---|---|
| Anterior | **8.3** (Ámbar / Ámbar bronce) | **8.1** (Azul / Celeste intenso) | 6 / 4 |
| Referencia sin ajustar | 6.5 (Índigo / Violeta) | 7.9 (Índigo / Violeta) | 2 / 1 |
| **Publicada** | **12.2** (Azul petróleo / Grafito, que difieren en tono y luminosidad) | **13.1** (Violeta / Púrpura) | 3 / **0** |

Comprobaciones adicionales:
- **Rojo y verde:** ΔE00 frente a los rojos semánticos `#B91C1C`, `#DC2626` y `#EF4444` es ≥ 19.1 (el más cercano es Fucsia). Frente a los verdes `#15803D` y `#86EFAC` es ≥ 30.5.
- **Amarillo:** ningún color tiene tono amarillo; desaparecen dorado y ámbar.
- **Iniciales del avatar:** contraste ≥ 4.5:1 en los 10 colores y en ambos temas (mínimo 4.55), verificado también en Chromium.

## Pruebas

| Suite | Resultado | Archivo |
|---|---|---|
| Nueva `tests/ui/owner-palette.ui.test.mjs` (claro y oscuro: selector, Kanban real y banco de 10 tarjetas) | **2/2 PASS** | `owner-palette-results.txt` |
| Node | **221/221 PASS** | `node-results.txt` |
| UI Chromium completa | **200 PASS / 0 FAIL / 6 SKIP** (los mismos 6 históricos de presupuesto/carga; no cuentan como aprobados) | `ui-results.txt` |
| `tsc` y `vite build` | PASS | `build-results.txt` |

- **Qué verifica la nueva suite:**
  - 10 opciones, con nombres y orden exactos;
  - el color computado de cada muestra en claro y oscuro;
  - 10 colores y 10 tintes de fondo distintos;
  - contraste ≥ 4.5:1 de las iniciales;
  - 0 errores JS.
- **Suites existentes actualizadas:** `dashboard-boards` y `boards-dashboard-checklists` comprobaban los valores RGB y nombres antiguos («Dorado», «Ámbar», «Ámbar bronce»). Se actualizaron a los nuevos nombres y valores. Sus aserciones de comportamiento no cambiaron: persistencia por RPC, aplicación en Kanban y Tabla, unicidad, opción ajena deshabilitada y colores retirados no ofrecidos.

## Capturas (`screenshots/`)

`before-*` y `after-*` en claro y oscuro:
- `selector-*`: el panel «Mi color de tarjeta» real;
- `kanban-*`: el tablero real, con los cuatro responsables de las fixtures;
- `banco-*`: diez clones de una tarjeta real del Kanban con el CSS de producción, uno por color, para inspeccionarlos juntos.

Inspección visual de cada captura (además de la automatización):
- **Antes:** dorado, dorado claro, ámbar y ámbar bronce forman una familia amarilla y marrón; pizarra, pizarra acero y celeste intenso, una familia azul grisácea.
- **Después:** diez colores con tono y luminosidad separables tanto en franja y avatar como en el tinte.
- **Pares más cercanos:**
  - Cian / Azul petróleo y Celeste / Cian se distinguen por luminosidad (medio frente a oscuro; claro frente a medio);
  - Grafito / Pizarra, por luminosidad;
  - Índigo / Violeta / Púrpura / Fucsia avanzan de azul violáceo a rosa.
- **Sin cambios:** prioridades, bloqueo y textos de la tarjeta.

## Autoevaluación (1–10)

| Criterio | Nota | Justificación |
|---|---|---|
| Diferenciación cromática | 9 | El ΔE00 mínimo pasa de 8.3/8.1 a 12.2/13.1 y no quedan familias de casi duplicados. No es 10 porque, sin amarillo, rojo ni verde, Celeste, Cian y Azul petróleo comparten familia de tono y se separan sobre todo por luminosidad; en el tinte del 7 % (claro) siguen siendo sutiles por diseño. |
| Consistencia claro/oscuro | 9 | Cada color conserva su identidad en ambos temas, con contraste de franja ≥ 3.3:1 en oscuro y de iniciales ≥ 4.5:1. La inversión de Grafito y Pizarra en oscuro es intencional y ya existía. |
| Profesionalidad | 9 | Tonos corporativos fríos con dos acentos cálidos (Púrpura, Fucsia). Los tintes siguen siendo suaves y las tarjetas no se convierten en bloques de color. |
| Contraste | 9 | Iniciales ≥ 4.5:1 en los 20 casos. Celeste y Pizarra en claro tienen franja de 2.1–2.6:1, pero están delimitadas por el filete de tinta de 1 px existente (igual que la paleta anterior, cuyo dorado tenía 1.8:1). |
| Conservación del componente | 10 | Sin cambios de marcado, tamaños, espaciado ni comportamiento del selector. |

## Limitaciones

- Las etiquetas del catálogo del servidor (`app_private.internal_card_color_catalog.label`) siguen con los nombres antiguos: la regla de no modificar Supabase impide cambiarlas. La interfaz no las usa, porque las etiquetas visibles salen de `card-palette.ts`.
- El nombre interno de cada identificador ya no describe su color (p. ej. `dorado` = Índigo). Está documentado en `card-palette.ts`.
- Los usuarios que ya tenían un identificador asignado ven su nuevo color de forma automática; no se notifica el cambio.
- No se verificó en producción con perfiles internos reales (pendiente 1 de CLAUDE.md).
