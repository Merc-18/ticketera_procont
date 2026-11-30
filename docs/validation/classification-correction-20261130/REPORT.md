# Corrección de clasificación y Proyecto — 30/11/2026

Base publicada exacta: `a7570f0e1158b02ce38786b9322b060eff372a65` (PR #10). Ejecutor: **Codex**, sin Claude ni agentes delegados. Copia independiente escribible; checkout original y cambios previos preservados.

## Decisión corregida y alcance

**Producto → Subproducto → Proyecto → Ticket → Checklist** sustituye expresamente la retirada de Subproducto de PR #10. No se revierte esa PR completa ni los refinamientos de PR #7–9. Producto se resuelve con catalog_systems; Subproducto con catalog_subsystems y pertenencia real al Producto; Proyecto con portfolio_initiatives; Ticket con public.projects. La jerarquía funcional no inventa una FK entre la clasificación de la solicitud y el proyecto operativo.

- Tarjetas: título, Producto y Proyecto opcionales, prioridad, edad Lima, checklist real de 30 px y avatares de iniciales. Sin Subproducto, Portafolio, placeholders, lápiz ni checkbox permanente. Se conserva bloqueo, arrastre, selección múltiple por teclado/clic y acciones masivas.
- Subproducto restaurado en filtros, búsqueda, creación interna, clasificación/confirmación, detalle, Tabla, Gantt, Roadmap y CSV. Depende del Producto, muestra solo hijos válidos y respeta requires_subproject según el contrato existente. Cambiar Producto limpia la selección incompatible; un Producto sin hijos no reserva un selector vacío.
- Orden de filtros: Prioridad, Estudio, Producto, Subproducto, Proyecto, Responsable, Mi color. Proyecto filtra initiative_id de forma independiente y combinable. Limpiar restablece filtros, búsqueda y selección múltiple. Se elimina la preferencia antigua de Portafolio sin borrar las válidas de clasificación/proyecto/estudio/responsable.
- Portafolio desaparece de las superficies internas de tickets. Creación, M20 y edición eligen Proyecto directamente y derivan el portfolio_id real de portfolio_initiatives para las mismas RPC. «Sin proyecto» es una decisión explícita. No se elimina el módulo administrativo.

Portal público de clientes y administración de catálogos excluidos. **Sin SQL, migraciones, cambios de Supabase, backend, RPC, RLS o datos existentes.** Los adaptadores de operaciones, hooks de datos y tipos de backend permanecen idénticos a la base. Los IDs técnicos se conservan para compatibilidad; no constituyen etiquetas visibles.

## Compatibilidad y límite histórico

Un registro que solo tiene padre técnico, sin initiative_id, conserva exactamente esa relación y no genera una escritura automática al abrir/guardar el detalle. Cambiar a un Proyecto válido o «Sin proyecto» requiere una acción explícita. Una iniciativa asignada inactiva se conserva como opción actual. Si un identificador histórico no está en el catálogo o su padre no coincide, se impide guardar esa relación hasta poder resolverla de forma segura; no se inventa un padre ni se modifica el servidor. La falta de selector de Subproducto documentada en PR #10 queda resuelta en las pantallas internas por esta restauración.

## Validación ejecutada y procedencia

Chromium y React reales sobre Vite; Auth, REST, catálogos, snapshots y respuestas RPC son **fixtures locales simuladas**, con red externa bloqueada. No son E2E autenticados contra el servicio publicado, ni acreditan ejecución real de RPC, entrega de Realtime o persistencia en Supabase. Las comprobaciones verifican la interacción, payload exacto y conservación del contrato. No se escribieron registros de producción ni se repitieron suites completas.

| Comprobación | Resultado y evidencia |
| --- | --- |
| Lógica focalizada: jerarquía/edad Lima, derivación del padre, históricos y CSV paginado | **27 PASS**, [registro](node-initial-results.txt) |
| UI focalizada de tarjetas/clasificación | **22 casos distintos PASS**: [21 iniciales](focused-initial-results.txt) + [1 adicional de reapertura, archivado e historial](reopen-audit-results.txt) |
| Regresiones de vistas/formularios/catálogos | **22 casos distintos verificados**: [20 PASS iniciales y 2 expectativas antiguas fallidas](related-initial-results.txt), [2 corregidas PASS](client-origin-retest-results.txt). M20 se reforzó y [repitió solo ese caso: PASS](m20-final-results.txt), sin sumarlo otra vez |
| Capturas base a7570f0 | **8 escenarios PASS**, [registro](baseline-results.txt), mismo harness y fixtures aplicados a archivo exacto del commit base |
| TypeScript y producción | **PASS**: npm run build ejecuta tsc y vite build; [registro final](build-final.txt) |
| Integridad del cambio | git diff --check; sin diferencias en supabase/, operations.ts, board.ts, tipos/hooks, portal cliente, administración ni lockfile |

Total de UI de la corrección: **44 casos distintos**. Las 8 comprobaciones de la base son solo comparación visual, no se suman. Los logs conservan las expectativas fallidas previas para no ocultar el proceso: exigían subsystem_id incluso cuando el producto de la fixture no tenía hijos y el adaptador omite campos nulos. Se corrigieron para comprobar el valor elegido y el contrato real. Una sincronización de prueba de edición se ajustó para esperar la respuesta y la recarga, sin cambiar el comportamiento del producto. No se repitieron suites ajenas al alcance.

Cobertura: Producto con dos Subproductos y otro sin hijos; cambio/limpieza; dos tickets compartiendo Proyecto con distinta clasificación y checklist; Proyecto sin tickets; filtros separados y combinados con Estudio/Responsable/Prioridad; búsqueda por Subproducto sin Portafolio; preferencias con recarga/catálogo obsoleto/error; creación cliente/interna; clasificación requerida y M20 atómica simulada; asociación/retirada explícita de Proyecto; histórico sin initiative_id; reapertura/archivo e historial entregado por servidor; Tabla/Gantt/Roadmap/Dashboard/CSV de completados; selección/cancelación/error masivo y accesibilidad de teclado. Fixtures de tarjeta 0/0, 2/4, 3/3 y 3/18, con/sin responsable, bloqueado/no bloqueado, producto/proyecto ausentes.

Reproducción focalizada:

```sh
node --test tests/portfolio-internal-ticket.test.mjs tests/ticket-age-hierarchy.test.mjs tests/ticket-export.test.mjs
CHROMIUM_EXECUTABLE=/home/procont/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome node --test tests/ui/compact-ticket-cards.ui.test.mjs
npm run build
```

Las regresiones relacionadas se seleccionaron por nombre en boards-dashboard-checklists, portfolio-cards-ticket, portfolio-catalog-refresh, qa-integral y ticket-age-hierarchy. Los nombres de algunos logs iniciales conservan «Portafolio» por proceder de la suite anterior; los cuerpos y nombres vigentes comprueban su ausencia en tickets y la conservación del módulo administrativo.

## Inspección visual real y autocrítica

Se abrieron e inspeccionaron imágenes antes/después a **320, 390, 834 y 1440 px, claro y oscuro**, no solo sus medidas automáticas. [Galería comparativa](GALLERY.md), [manifiesto base](before-captures.json) y [manifiesto final](after-captures.json), con huellas SHA-256. Se revisaron también detalle a 390, creación oscura, Tabla a 834 y selección móvil.

Las ocho combinaciones mantienen tarjetas proporcionadas, prioridad y edad alineadas, checklist y avatares en el mismo pie. No hay checkbox permanente, nombres duplicados, microacciones, placeholders ni controles superpuestos. Los nombres largos se truncan con tooltip; el desplazamiento horizontal permanece dentro del Kanban/Tabla. A 320, la barra se apila y ocupa altura significativa antes del tablero. A 834, Responsable pasa a otra fila al añadir Subproducto; sigue siendo accesible y conserva el orden. El esquema existente no convierte todos los nombres largos en texto visible completo: la información completa queda en tooltip y detalle.

| Criterio | Nota / 10 | Justificación |
| --- | --- | --- |
| Jerarquía visual | 9 | El título domina; Producto/Proyecto aportan contexto sin reintroducir Subproducto en la tarjeta. |
| Densidad | 8.5 | Pie y ausencias conservan altura natural; la barra móvil sigue siendo extensa por sus filtros. |
| Alineación | 9 | Edad/prioridad y checklist/avatares consistentes, sin solapamientos. |
| Legibilidad | 9 | Contraste en ambos temas y nombres completos accesibles; truncamiento necesario en columnas estrechas. |
| Responsive | 8 | Sin desbordamiento del documento a cuatro anchos; Kanban y Tabla requieren desplazamiento horizontal y la barra a 320 ocupa varias filas. |

**Evaluación global: 8.7/10.** La valoración corresponde a inspección real de fixtures con nombres largos; no sustituye pruebas con credenciales reales ni certifica la totalidad del backend. La publicación se verifica por GitHub/Vercel y versión visible, con comprobación pública de solo lectura registrada al terminar.
