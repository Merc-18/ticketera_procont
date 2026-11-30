# Equipo › Proyectos: administración plana sin portafolios visibles (30/11/2026)

- **Ejecutor:** Claude Code (no se utilizó Codex), 30/11/2026.
- **Base:** `main` `55b835047db2b5229d456a9baf66a1f87461793a`. Rama: `feat/projects-admin-hide-portfolios-20261130`.
- **Entorno:** WSL2 local, Node 26.8.2, Chromium (playwright-core 1.62.1) y Vite. Supabase se **sustituyó por fixtures sintéticas locales** (`tests/ui/fixture-server.mjs` y rutas). No se leyeron ni escribieron datos de producción.
- **Fuera de alcance / no ejecutado:** SQL, migraciones, cambios de RPC, RLS o políticas, escritura de datos, el portal de clientes y la administración de catálogos.

## Decisión autorizada e implementación

| Regla | Implementación |
|---|---|
| La pestaña pasa a llamarse «Proyectos», con su título, descripción y botón «Nuevo proyecto» | `App.tsx` (pestaña `proyectos` y subtítulo de Equipo sin portafolios) y `components/admin/ProjectsPanel.tsx`, que sustituye a `PortfolioPanel.tsx`. |
| Lista plana de todos los proyectos, sea cual sea su portafolio técnico | Orden: primero los activos y luego por nombre. Cada fila muestra nombre, descripción, Activo/Inactivo, conteo de tickets, acciones y un detalle expandible. |
| «Gestión» es el contenedor técnico oculto | `resolveProjectContainer()` en `lib/portfolio-model.ts` lo busca por nombre en el catálogo: exactamente un registro activo, sin UUID fijo, normalizando NFC y espacios. Se resuelve al abrir el formulario y otra vez al guardar. |
| Si el contenedor falta o está duplicado, se bloquea la creación | El panel muestra un error claro que no nombra el contenedor y nunca llama a `save_portfolio`. La edición y la activación de proyectos siguen disponibles. |
| Editar y activar/desactivar conservan el padre | `save_portfolio_initiative` recibe el `portfolio_id` original del proyecto; además, la RPC rechaza cualquier cambio de padre. |
| «Tickets sin proyecto» | Reúne todos los tickets con `initiative_id` nulo, tengan o no padre histórico, en una sola sección sin agrupar. |
| La interfaz no escribe portafolios | Se eliminó el cliente `savePortfolio`; la interfaz solo usa `save_portfolio_initiative`. |
| Permisos | Sin cambios: `canManage = superadmin/admin`. Developer y viewer tienen solo lectura. RLS intacta. |
| Mensajes de error del servidor | `projectErrorMessage()` reformula los textos de la RPC que mencionan «portafolio» o «iniciativa» para que hablen de proyectos. |
| Nombres duplicados | La interfaz bloquea un nombre que ya use otro proyecto, sin distinguir mayúsculas, aunque esté bajo otro padre técnico. La lista es plana y los selectores de tickets eligen el proyecto por nombre. |

La creación y el detalle de tickets, y la validación de solicitudes, conservan el selector **Proyecto** de PR #11 (`PortfolioProjectFields`), que deriva `portfolio_id` del proyecto elegido. Ese código no cambió y lo cubren las regresiones de abajo.

## Resultados

| Suite | Resultado | Archivo |
|---|---|---|
| Nueva suite `tests/ui/projects-admin.ui.test.mjs` (8 capturas con comprobación de geometría y 14 pruebas funcionales) | **22/22 PASS** | `projects-admin-results.txt` |
| Node (modelos, contratos y payloads), con 2 pruebas nuevas del contenedor y de nombres | **221/221 PASS** | `node-results.txt` |
| UI Chromium completa | **198 PASS / 0 FAIL / 6 SKIP** (los mismos 6 SKIP históricos de presupuesto/carga, que no cuentan como aprobados) | `ui-results.txt` |
| Ejecución focalizada final (projects-admin, portfolio-cards-ticket y qa-integral) | **42/42 PASS** | `focused-final-results.txt` |
| `tsc` y `vite build` | PASS | `build-results.txt` |

Las pruebas funcionales cubren:
- creación bajo Gestión como superadmin y como admin, con el payload `{portfolio_id: Gestión, name, description}` y sin selector;
- edición de un proyecto de Gestión y de uno de un portafolio histórico, cada uno con su padre intacto;
- activación y desactivación de proyectos de distintos portafolios;
- una lista plana construida a partir de tres portafolios;
- consulta de los tickets asociados, incluidos completados y archivados;
- «Tickets sin proyecto», con padre histórico y sin él;
- búsqueda, incluido el caso sin resultados y la comprobación de que buscar «gestión» no encuentra nada;
- nombres duplicados;
- Gestión ausente, inactivo y duplicado;
- error al cargar el catálogo;
- developer y viewer en solo lectura;
- que el panel nunca muestre «portafolio», «Gestión» ni los nombres de portafolios históricos, y que ninguna RPC escriba portafolios.

**Prueba preexistente corregida:** `portal-navigation` #13 esperaba una columna «Portafolio» en el CSV. Ya fallaba en la base `55b8350` (`base-55b8350-portal-navigation-results.txt`) porque PR #11 retiró esa columna. Se alineó su expectativa con TIME-001 (CSV sin Portafolio); el código de exportación no se tocó.

## Capturas (`screenshots/`)

- Antes (`before-*`): Equipo › «Portafolios y proyectos» a 320, 390, 834 y 1440 px, en modo claro y oscuro. Se ven la agrupación por portafolio, «Nuevo portafolio», «Nuevo proyecto en Gestión» y «Tickets independientes (sin portafolio)».
- Después (`after-equipo-*`): las mismas 8 combinaciones, con «Beneficiarios finales» expandido.
- Pantallas adicionales: `after-crear-formulario.png` (admin), `after-editar-formulario.png` y `after-error-contenedor.png` (Gestión duplicado).

Además de las comprobaciones automáticas (sin scroll horizontal en los cuatro anchos y 0 errores JS), revisé cada captura a mano. Corregí estos defectos durante la revisión:
- el contador «2 tickets» tocaba el borde a 320 px;
- el placeholder de búsqueda se truncaba;
- las píldoras de estado no quedaban alineadas porque los botones tenían anchos distintos;
- a 320 px quedaba un chevron solo en su línea;
- en móvil, la fila de acciones ocupaba demasiado espacio; ahora «Editar» es solo un icono allí y conserva su nombre accesible completo.

## Autoevaluación UX/UI (1–10)

| Criterio | Nota | Justificación |
|---|---|---|
| Jerarquía | 9 | Un único título y una única acción principal. Cada fila se lee en orden: nombre, descripción, y luego estado y conteo. Las acciones usan botones discretos y «Tickets sin proyecto» se distingue con un borde discontinuo. |
| Densidad | 8 | Una sola superficie con filas separadas por líneas, en lugar de una tarjeta por elemento. En móvil, estado, conteo y acciones bajan a una segunda línea, lo que es aceptable a 320 px. |
| Alineación | 9 | El conteo y el botón de estado tienen ancho fijo, así que las píldoras quedan alineadas en escritorio. La descripción y los metadatos van sangrados bajo el nombre. |
| Legibilidad | 9 | Los nombres y descripciones largos se recortan a 2 líneas, con tooltip. El estado combina un punto (relleno o hueco) con texto, así que no depende solo del color, y tiene buen contraste en ambos temas. |
| Responsive | 8 | Sin desbordes a 320, 390, 834 ni 1440 px. Las áreas táctiles miden 44 px. A 320 px, la búsqueda y el botón principal ocupan todo el ancho. |

## Limitaciones

- No se validó contra el Supabase alojado ni con perfiles internos reales activos; sigue pendiente como punto 1 de CLAUDE.md. Para que la creación funcione, los datos reales de `xsxdpaiivklqeudgqoqf` deben tener **exactamente un «Gestión» activo**. Si no es así, la interfaz bloquea la creación con un error y no crea ningún portafolio.
- Los nombres duplicados solo se validan en la interfaz. La RPC sigue exigiendo unicidad únicamente dentro de cada portafolio.
- Los tickets cuyo `initiative_id` apunta a un proyecto que el usuario no ve en el catálogo no se listan; es el mismo comportamiento del panel anterior.
