# Producto → Proyecto → Ticket → Checklist — 30/11/2026

> **Antecedente histórico sustituido.** La decisión de PR #10 de retirar Subproducto fue corregida: Producto → Subproducto → Proyecto → Ticket → Checklist; Portafolio deja de ser dimensión visible interna. Este documento conserva la evidencia del corte anterior, no la regla vigente. Ver [corrección actual](../classification-correction-20261130/REPORT.md).

Base exacta: último main publicado `e60ad2694b205dd478354327f9c95752024ca676`, versión `202611300958`. Ejecutor: Codex, sin Claude. Copia independiente escribible; checkout original y cambios previos conservados.

## Decisión, alcance y resultado

La jerarquía funcional interna definitiva es **Producto → Proyecto → Ticket → Checklist**, sin clasificación intermedia. Sustituye los requisitos anteriores. AGENTS.md, PRODUCT_REQUIREMENTS.md, README, instrucciones del proyecto y referencias normativas relacionadas se actualizan para evitar reintroducir el nivel retirado. Los informes previos son evidencia histórica.

Alcance confirmado por el usuario durante la ejecución: pantallas internas y limitación histórica documentada; **portal de clientes y administración de catálogos fuera de esta corrección**. No se cambian backend, Supabase, RPC, RLS, contratos, migraciones ni datos.

- Producto se resuelve por `requests.system_id → catalog_systems`; Proyecto por `initiative_id → portfolio_initiatives`, respetando su `portfolio_id` real. No se inventa una relación producto/proyecto. La clasificación histórica deja de intervenir en presentación, filtros, búsqueda y exportaciones internas.
- Tarjetas: título, Producto y Proyecto opcionales, prioridad, antigüedad, checklist y avatar. Sin placeholders, separadores vacíos, espacio reservado, portafolio ni microacciones. Se preservan avatares únicos, bloqueo, colores personales, checklist de 30 px, edad Lima, selección explícita, arrastre y accesibilidad.
- Orden de filtros: **Prioridad, Estudio, Producto, Proyecto, Portafolio, Responsable, Mi color de tarjeta**. Proyecto usa el catálogo completo de `portfolio_initiatives`, filtra `initiative_id` y no depende de Producto o Portafolio. Portafolio solo filtra su relación administrativa. Se conservan las restricciones de filtrado por responsable según rol.
- Se omiten controles de catálogo vacío y se evita deshabilitar Proyecto por Producto. Los nombres accesibles de los filtros son explícitos. Una preferencia antigua de iniciativa dentro de Portafolio se traslada a Proyecto; las preferencias inválidas se limpian tras cargar correctamente el catálogo, sin perderlas durante error/revalidación.
- Los filtros se aplican también a Tabla/Gantt/Roadmap y a completados/archivados. Limpiar restablece todos los valores, búsqueda y selección múltiple, incluido Responsable desde la vista sin resultados. La búsqueda usa título/número, Producto/Proyecto reales y metadatos administrativos permitidos; nunca la dimensión retirada ni placeholders.
- Detalle y formularios internos de creación/validación ya no ofrecen el selector retirado. El encabezado del detalle tampoco usa Portafolio como jerarquía; su gestión administrativa separada permanece. Tabla conserva Portafolio como metadato identificado, separado del componente de jerarquía.
- CSV de Tabla, Gantt, Dashboard y tickets terminados eliminan la columna retirada y mantienen correspondencia entre cabeceras y valores. Producto/Proyecto ausentes se exportan vacíos; no se borran sus datos originales.

## Compatibilidad y limitación real aceptada

Se preservan en los registros los identificadores históricos `subsystem_id` y `requested_subsystem_id`. La aprobación conserva el identificador clasificado existente; no se le asigna uno arbitrario ni se cambia el original solicitado. El nuevo componente de presentación no modifica los objetos que recibe.

Los contratos existentes todavía pueden exigir esa clasificación para crear un ticket originado por cliente o aprobar solicitudes de determinados productos. Esto consta en las fuentes históricas de [alta interna](../../../supabase/migrations/20261124000200_suggested_checklists_portfolios_internal_tickets.sql) y [aprobación](../../../supabase/migrations/20261123000300_internal_area_scope_and_card_preferences.sql), leídas sin ejecutar SQL. Al retirar el selector sin cambiar esas RPC, las operaciones afectadas pueden continuar siendo rechazadas por el servidor. **La limitación fue consultada y aceptada por el usuario para este alcance frontend.** Se muestra un mensaje de configuración histórica/contacto administrativo, sin pedir seleccionar el nivel retirado ni inventar valores. No se declara resuelta esa restricción de backend.

No se ejecutaron consultas de negocio ni escrituras de producción. Permanecen idénticos `supabase/`, `contracts/`, hooks, tipos de base, adaptadores de operaciones, lockfile, snapshot QA, portal de clientes y administración de catálogos. La UI de validación cambia su presentación y conserva el valor histórico al llamar al adaptador existente.

## Pruebas focalizadas y procedencia

React/Vite/Chromium reales, Auth/REST ficticios locales en loopback y red externa del navegador bloqueada. Persistencia solo en memoria de fixtures. No es E2E autenticado alojado. Todos los resultados siguientes corresponden al 30/11; no se suman ejecuciones repetidas.

| Comprobación | Resultado | Evidencia |
|---|---|---|
| Suite focalizada de tarjetas/filtros/vistas/formulario | **20 PASS, 0 FAIL** | [Log](focused-final-results.txt) |
| Regresiones relacionadas seleccionadas | **21 PASS, 0 FAIL** | [Log](related-initial-results.txt) |
| Catálogo compartido, revalidación, error y sesión | **1 PASS, 0 FAIL** | [Log](catalog-revalidation-final.txt) |
| Jerarquía, conservación y exportación de métricas | **20 PASS, 0 FAIL** | [Log](node-final-results.txt) |
| Aprobación que conserva clasificación histórica | **1 PASS**, ya incluida en las 21 relacionadas | [Log](historical-approval-results.txt) |
| Matriz visual tras corregir elipsis | **8 PASS**, incluida en los 20 focalizados | [Log](visual-final-results.txt) |
| Capturas suplementarias y formularios finales | **4 PASS + 2 PASS**, repeticiones parciales para capturas, no adicionales | [Suplementarias](supplementary-final-results.txt), [formularios](form-captures-results.txt) |
| TypeScript y build final | **PASS** | [tsc + Vite](typecheck-build-final.txt) |
| Capturas base e60ad269 | **8 escenarios PASS**, sin acreditar reglas nuevas | [Log](baseline-results.txt) |

Los **42 casos UI únicos** verificados cubren productos con/sin proyecto, proyectos compartidos por tickets de productos distintos, independencia y combinación de Producto/Proyecto/Estudio/Portafolio/Responsable/Prioridad, búsqueda, limpieza desde ambos estados, migración de preferencia guardada, catálogos vacíos y revalidación entre sesiones, selección por ratón/teclado, cancelación, prioridad/archivado masivos, errores, viewer, arrastre normal/reducido, detalle, Tabla, Gantt, Roadmap, completados/archivados y formularios internos.

La regresión de aprobación verifica el payload de `classify_request` con el identificador histórico original. Las pruebas de exportación comprueban paginación/completitud, correspondencia de cabeceras/filas y ausencia del campo retirado. No se repiten suites completas, SQL, proveedores, Auth/Storage/Realtime alojados ni adjuntos ajenos al cambio. Los SKIP históricos no se ejecutaron ni se cuentan como aprobados.

En el desarrollo se corrigieron nombres accesibles de los selectores y esperas de carga diferida del arnés. La prueba de revalidación esperaba una jerarquía visible en un ticket que solo tenía Portafolio; ahora espera el filtro administrativo, ya que esa tarjeta debe omitir su jerarquía ausente. La primera ejecución focalizada quedó interrumpida y no cuenta como aprobación; los logs iniciales se conservan localmente en `.agent-artifacts/product-project-hierarchy-20261130/`. La pasada final completa de la suite focalizada es 20/20.

## Capturas y autocrítica visual

[Galería antes/después](GALLERY.md). Ocho combinaciones **320/390/834/1440 px × claro/oscuro**, mismos cuatro tickets antes y después, con datos completos/ausentes, dos productos, proyecto compartido, varios responsables, bloqueo y checklist 0/0, 2/4, 3/3 y 3/18. Se recorren además activos/completados/archivados y se capturan Tabla, detalle, formulario y selección móvil. Los manifiestos registran hashes, viewport y medidas; SHA256SUMS incluye todos los artefactos.

Se abrieron las ocho capturas finales, la tarjeta antes/después y las vistas suplementarias. Hallazgo visual corregido antes de publicar: tras eliminar el par de textos, el Producto único debía usar bloque en vez de grid para que la elipsis se dibujara correctamente. Se recapturó y revisó la matriz final.

| Criterio | Nota | Justificación |
|---|---|---|
| Jerarquía | 9/10 | Producto y Proyecto reconocibles, sin clasificación intermedia ni Portafolio en tarjetas; título sigue primero. |
| Densidad / proporción | 9/10 | Se conserva la tarjeta compacta sin huecos; no se añade una fila nueva al retirar la dimensión. |
| Alineación | 9/10 | Prioridad/edad y checklist/avatares mantienen sus ejes; barra ordenada sin controles cruzados. |
| Legibilidad | 8/10 | Producto usa toda la línea, con elipsis y tooltip; nombres largos requieren detalle para leerse completos. |
| Responsive | 8/10 | Sin overflow de documento ni controles superpuestos a los cuatro anchos. A 320 px los seis filtros ocupan bastante altura; Kanban/Tabla mantienen desplazamiento horizontal deliberado. |

Alturas de los cuatro casos activos: **166, 145, 118 y 125 px**, idénticas antes/después en ambos temas y los cuatro anchos; se preserva la compactación aprobada. No se otorga 10: el diseño conserva elipsis y el coste vertical de los filtros en móvil. No se detectaron placeholders, controles interiores, nombres repetidos, checkbox permanente ni pérdida de información de checklist.

## Publicación

PR y merge normal a main autorizados por el usuario. Se verifican el check Vercel del SHA final y el portal/recursos estáticos mediante GET, sin autenticación ni escrituras alojadas. SHA, deployment y versión visible posteriores al merge quedan en el recibo local de publicación y la entrega final, evitando un SHA circular dentro de su propio commit.
