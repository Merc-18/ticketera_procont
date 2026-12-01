# PR #16 — segunda iteración PRE-PWA

Implementado exclusivamente con **Codex** sobre la misma rama `fix/pre-pwa-features-card-operations-20261201`, a continuación del head auditado `cb71e09a4327677dd8a168cad73c70ab03ae1036`. Base del PR: main `f46024bc43cb4e7e173e69d981da3f9e16f0c7d1`. Auditoría de referencia: [comentario del PR #16](https://github.com/Merc-18/ticketera_procont/pull/16#issuecomment-7322599421). No se ejecutó Claude ni se delegaron agentes.

**Solo para nueva auditoría: no fusionar ni desplegar.** PWA suspendida; PR #15 excluida. Sin SQL remoto ni cambios de datos/Storage en producción. Se modifica exclusivamente la migración nueva todavía no aplicada por esta entrega, conservando intactas las 22 migraciones de main. Auto-deploy deshabilitado para esta rama en vercel.json.

## Corrección por hallazgo

| ID | Cambio y comprobación |
| --- | --- |
| B-1 | Portal, hook y mock restaurados exactamente a main. Las pruebas originales de cliente no se adaptaron a la regresión: los cuatro casos M16 desktop/laptop/tablet/móvil vuelven a pasar. [Comparación SHA-256 de 11 archivos](portal-restoration.json), incluido ux-four-areas.ui.test.mjs completo. El archivo mixto portal-navigation conserva sus casos cliente; mantiene cambios de las pestañas internas Features y CSV. |
| B-2 | Retirados textarea, botón, estado y RPC/grants de update_card_observations. Sin permiso sustituto: observaciones copiadas de solo lectura. PostgreSQL comprueba ausencia de la función y conservación de notas; UI comprueba ausencia de controles de edición. |
| M-1 | Snapshot y nuevo request interno conservan Estudio/código, Producto, Subproducto clasificado y solicitado, Área/Subárea/texto, Tipo ID/texto, prioridad solicitada, needs_code, data_system_involved, urgencia y observaciones, además de Feature/padre técnico, prioridad y contenido ya aprobado. Se comparan todos los campos contra el origen. Diez referencias de catálogo se validan y bloquean al preparar y confirmar; la desactivación produce error claro y ningún registro parcial. No se sustituye una clasificación inválida por otro ID. |
| M-2 | Feature únicamente para portfolio_initiatives; Ticket para la tarjeta public.projects; Proyecto en contextos técnicos Supabase, repositorio/configuración. Revisión manual de 108 líneas heredadas en documentación, además de roles, timeline, marca, hooks, vistas y exportación: [decisiones semánticas](SEMANTIC_REVIEW.md). No se renombran IDs, tablas, columnas o RPC. |
| Lista de responsables | Sustituido select multiple por casillas asociadas a etiquetas de al menos 44px. Clic/toque y Espacio mantienen las demás selecciones sin Ctrl. Contadores independientes de responsables y tarjetas, con singular/plural correcto. Prueba de selección aditiva, deselección, teclado y geometría. |

La copia de origen cliente es **Interno/INT**, con requester_name del creador interno, email NULL y sin client_request_links, request_access, tokens o identidad/propiedad del cliente. El cliente ficticio conserva acceso al origen y no a la copia. Se conservan notas, checklist y elementos completados, flujos/fases/estado, archivos y comentarios con su procedencia original. Todos los IDs nuevos son independientes y los responsables quedan NULL. No se inventan eventos históricos ni se atribuyen comentarios nuevos a otros usuarios.

Se conserva la infraestructura aprobada de reserva, carga privada, commit transaccional, idempotencia y recuperación. No se rehízo el protocolo ni las funciones de aprobación existentes. Las nuevas políticas de historia/archivos se ajustan a can_read_project, incluida la visibilidad por rol de tickets eliminados (observación m3). En táctil Duplicar sigue disponible en el detalle; no se añade gesto largo contextual (m4).

## Pruebas finales

| Suite | Resultado | Evidencia |
| --- | --- | --- |
| Node completa, tests/*.test.mjs | **228 PASS / 0 FAIL / 0 SKIP** | [Log](node-full.txt) |
| UI completa, tests/ui/*.ui.test.mjs | **217 PASS / 0 FAIL / 6 SKIP**, 223 registrados | [Log completo](ui-full-final.txt) |
| Portal original M16 | **14 PASS / 0 FAIL**, subconjunto de UI | [Log focalizado](portal-original.txt) |
| Contadores y geometrías finales | **11 PASS / 0 FAIL**, repetidos de UI | [Log](ui-counters-final.txt) |
| Área táctil responsive | **1 PASS / 0 FAIL**, repetido de UI | [Log](ui-target-area.txt) |
| PostgreSQL 17.12 local | **27 PASS / 0 FAIL** | [Log](database-local.txt), [resultado estructurado](database-local.json) |
| TypeScript | **PASS**, npx tsc --noEmit; también incluido en build final | [Salida sin errores](typescript.txt) |
| Build final | **PASS**, npm run build = tsc + vite build | [Log](build.txt) |
| Integridad | **PASS**, git diff --check; portal original idéntico; migraciones históricas/lockfile intactos | [Restauración](portal-restoration.json), [archivos](CHANGED_FILES.md) |

No se suman las repeticiones a la suite completa. Los seis SKIP ya existen en la suite original: cuatro pruebas de ingreso y dos de presupuesto de bundle condicionadas al modo de evidencia con build de producción. No se convierten en PASS ni se alteraron para esta corrección. Los cuatro fallos del portal reportados en auditoría sí se ejecutaron y pasan sin modificar sus pruebas.

La primera ejecución completa de esta corrección tuvo 216 PASS y un fallo de la antigua comprobación genérica de altura: medía el glifo checkbox de 18px en vez de su etiqueta táctil de 44px. La comprobación ahora mide el área asociada y tolera el redondeo subpíxel de Chromium (43.99px); mantiene el mínimo de los otros controles. [Resultado anterior conservado](ui-first-complete.txt). La repetición completa dio 217/0/6. Después solo se corrigió «Se crearán 1 tarjeta» a «Se creará 1 tarjeta»; se repitieron sus 11 casos afectados y TypeScript/build, sin repetir innecesariamente la suite completa.

Chromium/React reales con Auth/REST/RPC/Storage ficticios locales y red externa bloqueada. PostgreSQL real en clúster temporal por socket Unix, TCP deshabilitado; Auth y metadata de Storage son stubs. Las pruebas no equivalen a E2E alojado ni certifican el servicio binario de Storage. El caso de conservación usa **29 tickets, 43 objetos y 75 comentarios sintéticos**, con fingerprints de todos los registros anteriores; no es una lectura nueva ni una certificación de conteos de producción.

## Fallos parciales y limpieza

- Fallo en la tercera carga después de dos éxitos: no se llama commit ni se crean tarjetas. Una limpieza parcialmente fallida conserva el ID pendiente; el reintento elimina lo restante y después libera el ID.
- Error inyectado en la última tarjeta del lote: rollback de todos los requests/tickets/flujos/checklists. Un reintento de la misma intención crea el lote una sola vez; la respuesta incierta recupera sus IDs originales.
- Operación pendiente expirada con archivos: commit rechazado, cero tickets; su actor todavía puede cancelar y eliminar todas sus rutas reservadas. No se borra ningún adjunto original o confirmado.
- Terminada la suite SQL, no quedan directorios ni procesos del clúster temporal: [comprobación](cleanup-verification.json).

Una pestaña cerrada y la pérdida del ID pueden dejar staging privado abandonado. **No existe purga automática**; requiere revisión/limpieza autorizada, sin exponer ni enlazar esos objetos. PostgreSQL y Storage no comparten transacción distribuida: la garantía es la atomicidad de los registros visibles tras la carga completa, no el borrado físico instantáneo ante una caída. Esta limitación se documenta explícitamente (m2).

## Inspección y autocalificación UX/UI

[Galería antes/después](GALLERY.md). Antes: capturas conservadas del head auditado cb71e09, selector múltiple nativo. Después: casillas y tarjetas a **320, 390, 834 y 1440px en ambos temas**, inspeccionadas realmente. También se abrió la captura final del contador singular y foco de teclado. No se juzgó el resultado solo por tests.

| Criterio | Nota | Justificación |
| --- | --- | --- |
| Jerarquía | 9/10 | Título y contenido principal conservados; casillas, número seleccionado y confirmación distinguen decisión y efecto. |
| Densidad | 8.5/10 | Tarjetas compactas intactas; lista evita instrucciones Ctrl. El formulario completo sigue siendo largo. |
| Alineación | 9/10 | Casillas/nombres alineados, etiquetas táctiles completas y pie separado. Los nombres extensos aumentan la altura de sus filas. |
| Legibilidad | 9/10 | Foco visible y contraste claro/oscuro; nombres largos se ajustan. Las tarjetas conservan truncamiento con tooltip. |
| Responsive | 8.5/10 | Sin controles superpuestos ni desborde del formulario. A 320px la lista tiene scroll interno y el tablero conserva scroll horizontal entre fases. |

**Global: 8.8/10.** No constituye aprobación para publicar. Se mantienen avatares sin nombre duplicado, edad corta, checklist de 30px, bloqueo, selección/arrastre y ausencia de checkbox permanente/lápiz en tarjetas. Las casillas nuevas pertenecen únicamente al formulario de responsables.

## Límites antes de activar

Sigue pendiente una nueva auditoría independiente y autorización posterior para cualquier migración remota o despliegue. El drift remoto advertido por el auditor (migraciones extra, incluido antecedente de PR #15) no se integró ni se resolvió mediante SQL de producción. Hay que conciliarlo antes de activar. También siguen pendientes Storage binario y Realtime alojados. Un catálogo inactivo o inconsistente bloquea la copia sin perder contenido; los archivos históricos con metadata desconocida/fuera de límites siguen requiriendo revisión y no se omiten.

Documentación vigente: [contrato PRE-PWA](../../specs/CARD_OPERATIONS_PRE_PWA.md), AGENTS.md, CLAUDE.md, README, PRODUCT_REQUIREMENTS y PROJECT_STATUS. El informe anterior queda marcado como antecedente no aprobado. SHA de entrega y hora Perú se incluyen en el mismo PR y en la respuesta; este informe no pretende contener su propio hash.

## Reproducción local

```sh
node --test tests/*.test.mjs
CHROMIUM_EXECUTABLE=/ruta/chrome npm run test:ui
python3 supabase/tests/pre_pwa_card_operations_local.py --pg-bin /ruta/postgresql/17/bin --runtime-lib /ruta/librerias --scenario clean
npx tsc --noEmit
npm run build
```
