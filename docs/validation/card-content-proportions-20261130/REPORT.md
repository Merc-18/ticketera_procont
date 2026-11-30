# Tarjetas compactas sin placeholders ni microacciones — 30/11/2026

Base: último main publicado `3d2b4e677a9fba7652ec53f63c5ed35de7cbbcdc`, versión `202611300931`. Ejecutor: Codex, sin Claude. Se conserva la carpeta original y se trabaja en la copia independiente escribible. Intervención solo frontend, sin cambios de backend, Supabase o datos.

## Resultado

- Producto, subproducto y proyecto aparecen únicamente si tienen un nombre resuelto. Se omiten líneas, separadores y contenedores vacíos; tampoco se presentan textos de catálogo «no disponible» como contenido de tarjeta. Un producto sin subproducto usa toda la línea. Se conserva la validación de las parejas producto/subproducto y portafolio/proyecto; no se inventan relaciones.
- Se elimina el lápiz y todo el código de asignación rápida de ProjectCard, BoardColumn y su llamada desde Kanban. No hay botones secundarios dentro de la tarjeta. El detalle conserva el selector y la RPC existente de reasignación, comprobada con ID de ticket, flujo y usuario exactos.
- Pie de altura natural, sin los 44 px reservados para la microacción. Avatares de 24 px, con iniciales de 12 px y anillos personales separados, alineados con el checklist de 30 px y su contador real. Sin responsable no se dibuja avatar vacío ni se reserva su contenedor.
- Se ajustan separación entre bloques y altura de línea secundaria sin reducir el título. Las tarjetas completadas/archivadas tampoco se estiran para igualar alturas de su fila.
- Se mantienen prioridad, Hoy/1d/Nd desde projects.created_at por días civiles de Lima, bloqueo, colores personales, accesibilidad, apertura del detalle, arrastre y selección múltiple aprobada con sus acciones masivas.
- `ticketHierarchyValues` resuelve nombres opcionales en el frontend para las tarjetas. Detalle, Tabla y exportaciones mantienen las explicaciones de ausencia. No se modifican las RPC, hooks, tipos de base, contratos, lockfile ni snapshot QA.

## Casos y capturas

Matriz: **320, 390, 834 y 1440 px × claro/oscuro**, activos/completados/archivados. Mismos cuatro tickets sintéticos antes y después:

| Caso | Jerarquía | Checklist | Responsable / bloqueo |
|---|---|---|---|
| 1 | Producto + subproducto + proyecto completos, nombres largos | 3/18 | Dos responsables distintos, bloqueado |
| 2 | Producto + proyecto, sin subproducto | 3/3 | Usuario compartido por dos flujos, un único avatar; no bloqueado |
| 3 | Sin producto, subproducto ni proyecto | 0/0 | Sin responsable, sin avatar vacío; no bloqueado |
| 4 | Solo producto, sin subproducto ni proyecto | 2/4 | Con responsable; no bloqueado |

La prueba unitaria comprueba también referencias ausentes, obsoletas, parejas incompatibles y solicitud como array, conservando el contrato detallado. La barra de progreso verifica proporciones 0, 1/2, 1 y 3/18, sin dividir por cero. La geometría comprueba alineación vertical del checklist/avatar, contornos de anillos, separación de bloques y ausencia de overflow del documento.

[Galería antes/después](GALLERY.md), con las ocho vistas, detalle de tarjeta, detalle completo y selección móvil. Los manifiestos [antes](before-captures.json) y [después](after-captures.json) registran viewport, medidas y hashes. Capturas antes: fuente exacta de main@3d2b4e6 con el mismo escenario y arnés de captura; no se atribuye a esa base el cumplimiento de reglas nuevas.

| Ancho | Altura media antes | Altura media después | Reducción |
|---|---:|---:|---:|
| 320 px | 186,75 px | 143,75 px | 23,0 % |
| 390 px | 186,75 px | 143,75 px | 23,0 % |
| 834 px | 186,75 px | 143,75 px | 23,0 % |
| 1440 px | 186,75 px | 143,75 px | 23,0 % |

Valores para los cuatro casos activos en ambos temas, dependientes del contenido. Rango final: **118–166 px**. Las tarjetas sin datos de jerarquía se acortan por ausencia real de nodos, sin una altura uniforme prefijada.

## Autocrítica visual

Se abrieron y revisaron las ocho capturas finales, además de tarjeta antes/después y selección a 320 px. La aprobación incluye inspección visual y no se apoya solo en tests.

| Criterio | Nota | Justificación |
|---|---|---|
| Jerarquía | 9/10 | Título primero, jerarquía real secundaria y prioridad/edad visibles; sin mensajes de ausencia que compitan. |
| Densidad / proporción | 9/10 | Se elimina el pie de microacciones y las filas vacías; cada tarjeta mide según su contenido. Checklist y responsable comparten línea. |
| Alineación | 9/10 | Contador y avatares centrados en el mismo eje, sin cruces de anillos ni controles interiores. |
| Legibilidad | 8/10 | Título de 15 px intacto y secundarios de 12–13 px legibles en ambos temas. Nombres largos siguen necesitando tooltip o detalle; iniciales pequeñas son la concesión de compactación. |
| Responsive | 9/10 | Las cuatro anchuras conservan tarjeta y foco accesibles, sin overflow de documento. El Kanban mantiene su desplazamiento horizontal y la barra masiva temporal. |

No se otorga 10: una tarjeta compacta no expone completos los nombres largos y el tablero móvil mantiene su navegación horizontal. No se detectaron placeholders, microacciones, nombres duplicados ni controles superpuestos dentro de las tarjetas revisadas.

## Validación focalizada, sin regresión indiscriminada

| Ejecución del 30/11 | Resultado |
|---|---|
| [Suite final de tarjetas](focused-final-results.txt) | **15 PASS, 0 FAIL** |
| [Regresiones relacionadas](affected-initial-results.txt) | **18 PASS**; un caso QA conservaba expectativas del diseño anterior y se actualizó |
| [Caso QA final corregido](qa-card-regression-final.txt) | **1 PASS, 0 FAIL**; reejecutado solo ese caso |
| [Jerarquía y cálculo Lima](hierarchy-results.txt) | **7 PASS, 0 FAIL** |
| [TypeScript y build](build-results.txt) | **PASS**, npm run build = tsc + Vite |
| [Capturas base](baseline-results.txt) | **8 escenarios PASS**, sin errores JS |

Los 34 casos UI únicos verificados comprueban contenido, contraste, geometría, vistas relacionadas, detalle, selección por clic/Enter/Espacio, deselección, Cancelar/Escape, arrastre normal/reducido, prioridad y archivado masivos con superadmin/admin/developer simulados, viewer, errores, bloqueo durante envío y limpieza de IDs al filtrar/cambiar vista. La nueva comprobación de asignación abre el detalle, cambia usuario y verifica el payload de `operate_board_ticket` sin escribir datos alojados. No se suman las repeticiones de la suite de tarjetas ni la prueba aislada de asignación.

La única regresión relacionada que hubo que actualizar esperaba un contenedor de jerarquía siempre presente y el mismo placeholder en Kanban y Tabla. El diseño solicitado elimina ese nodo en la tarjeta y conserva la explicación en Tabla. El log inicial queda identificado como tal; el caso final corregido pasa. No es un fallo pendiente de la aplicación.

Entorno: Node, React/Vite y Chromium reales, Auth/REST ficticios locales, red externa bloqueada. Persistencia únicamente en memoria de fixtures. No se repiten suites de backend, SQL, proveedores o adjuntos. Los seis SKIP históricos ajenos a este cambio no se ejecutaron ni se cuentan como aprobados. Esto no constituye E2E autenticado en producción.

## Publicación

Entrega mediante PR y merge normal a main autorizado. Después del merge se verifican el check Vercel para el SHA final, el portal público y sus recursos estáticos, la versión visible y los estilos compactos servidos. El recibo local de publicación y la entrega final registran esos datos, evitando un SHA circular dentro del propio commit. No se envían solicitudes de escritura a producción.
