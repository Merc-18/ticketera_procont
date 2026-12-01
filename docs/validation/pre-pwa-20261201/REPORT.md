# PRE-PWA — resultado para auditoría

> **Antecedente de primera iteración cb71e09, NO APROBADO en auditoría.** Sus suites UI eran focalizadas: la suite completa externa encontró cuatro fallos del portal que este informe no cubría. La edición de observaciones y la copia incompleta de clasificación se corrigen en la [segunda iteración vigente](../pre-pwa-iteration2-20261201/REPORT.md); sus nuevas pruebas y reglas prevalecen.

Ejecutor: **Codex**, sin Claude ni agentes delegados. Instrucción 01/12/2026 12:21 Perú. Base main verificada antes del commit: **f46024bc43cb4e7e173e69d981da3f9e16f0c7d1**. Una rama independiente: `fix/pre-pwa-features-card-operations-20261201`. El checkout original protegido y sus cambios previos quedan intactos.

**Entrega: un PR para auditoría, sin merge ni despliegue. PWA suspendida y PR #15 no integrada. No se ejecutó SQL ni se escribieron datos en producción.** La migración nueva solo se aplicó a PostgreSQL desechable por socket local. No se actualizaron dependencias/lockfile ni se renombraron tablas, columnas, IDs o RPC existentes.

## Resultado funcional

- **Features** sustituye la denominación anterior del módulo, con **Feature** singular en filtros, jerarquía, formularios, detalle, administración y exportaciones. Producto → Subproducto → Features → Ticket → Checklist. La tabla `projects` sigue representando Ticket; los textos antiguos que confundían ese registro con la clasificación se corrigen a Ticket. Se conservan preferencias e identificadores técnicos.
- Alta manual del Board para admin/superadmin: selección de responsables activos, deduplicación, contador antes de confirmar, una tarjeta independiente por persona y réplica de contenido, observaciones, checklist y adjuntos. No amplía los permisos de developer/viewer. Aprobación M20 y portal cliente conservan una sola solicitud/tarjeta por su operación actual.
- Duplicar desde clic secundario o menú de teclado (Shift+F10/tecla contextual) y desde el detalle. Snapshot real del servidor; nuevos UUID, número INT, fecha, flujos/checklist/archivos independientes y responsables nulos. Se conservan fase/estado/bloqueo del origen sin inventar transiciones históricas. Un origen cliente pasa a interno y no recibe tracking ni client links.
- Comentarios heredados en una tabla histórica separada: texto, usuario/nombre registrado, fecha, número e ID del ticket de origen. No se insertan comentarios nuevos atribuidos a terceros ni se copian notificaciones/eventos de auditoría. Se conserva también la atribución importada que ya esté dentro del texto. Copiar otra copia mantiene esa procedencia inicial.
- Protocolo nuevo: preparar/reservar, cargar archivos privados sin upsert y confirmar todos los registros en una transacción. Reintentos y concurrencia devuelven las mismas IDs; un error en la última tarjeta revierte todo el lote. Respuesta incierta recuperable por ID pendiente en sessionStorage; cancelar marca primero y limpia staging después.

Contrato y reglas completas: [CARD_OPERATIONS_PRE_PWA.md](../../specs/CARD_OPERATIONS_PRE_PWA.md). Se actualizaron AGENTS.md, CLAUDE.md, README, PROJECT_STATUS y las especificaciones vigentes. Los informes de validación de entregas anteriores permanecen como evidencia histórica.

## Pruebas y procedencia

| Grupo | Resultado | Evidencia |
| --- | --- | --- |
| Lógica focalizada | **34 casos distintos PASS** | [Node](node-final.txt); [5 casos cliente repetidos tras tipado](client-final.txt), sin sumarlos otra vez |
| UI focalizada | **36 casos distintos verificados** | [28 iniciales: 26 PASS y 2 expectativas antiguas de texto](ui-focused-initial.txt), [2 corregidas PASS](ui-bulk-final.txt), [14 nuevas finales PASS](ui-new-final.txt): seis ya incluidas en los 28 y ocho geometrías adicionales. [Procedencia reforzada: 1 repetido PASS](ui-provenance-final.txt), sin volverlo a sumar |
| Regresiones UI relacionadas | **50 PASS / 0 FAIL** | [Administración, roles, formularios, confirmación, filtros, vistas y CSV](ui-related-final.txt) |
| PostgreSQL local | **23 comprobaciones PASS / 0 FAIL** | [Registro](database-final.txt) y [resultado estructurado](database-local.json) |
| Comparación base exacta | **8 escenarios PASS** | [Base f46024b](baseline-final.txt), fuera del conteo de corrección |
| TypeScript + build | **PASS** | [npm run build = tsc + vite build](build-final.txt) |
| Integridad | **PASS** | git diff --check; nuevas rutinas/DDL en una sola migración; migraciones anteriores y lockfile sin cambios |

**Total UI de corrección: 86 casos distintos**, no 86 operaciones alojadas. Chromium/React son reales sobre Vite; Auth/REST/RPC/Storage de UI son fixtures locales, con red externa bloqueada. PostgreSQL **17.12 real**, clúster temporal con TCP deshabilitado; Auth y metadata de Storage son stubs. No equivalen a E2E autenticado o binarios reales en Supabase Storage. No se contactó producción para validar las nuevas funciones.

La prueba de conservación usa **29 tickets, 43 objetos y 75 comentarios sintéticos** y compara fingerprints de todas las tablas existentes antes/después del DDL (el bucket nuevo es la única adición a la tabla de buckets). También verifica conservación de esos orígenes después de creación, fallos y duplicaciones. No es una nueva certificación de los conteos reales de producción.

La suite SQL comprueba responsables inválidos/inactivos/viewer/nulos, rol y actor, deduplicación, uploads incompletos/metadata incorrecta, commit concurrente, replay, fallo inyectado en la última copia y rollback completo, cancelación/limpieza, contenido completo, copia de otra copia, origen cliente→INT, clasificación obligatoria, Feature derivada, estados completado/archivado/bloqueado, ausencia de permisos/tokens heredados, notas independientes y cupo de adjuntos posterior. Las nuevas tablas tienen RLS; las funciones nuevas tienen search_path vacío y permisos explícitos; el contexto de copia por transacción es inaccesible al cliente. Revisión manual según las skills supabase:supabase y supabase:supabase-postgres-best-practices.

Se corrigió una intercepción del botón inferior por el contenido largo del formulario y se repitieron solo sus cuatro casos afectados. Las dos expectativas focalizadas antiguas decían Features al contar tickets de acciones masivas; se corrigieron y repitieron esos dos casos. Los logs conservan el primer resultado para no ocultar esos fallos. No se repitieron suites SQL remotas ni suites completas ajenas al alcance.

Reproducción:

```sh
node --test tests/card-operations.test.mjs tests/portfolio-internal-ticket.test.mjs tests/ticket-age-hierarchy.test.mjs tests/ticket-export.test.mjs
CHROMIUM_EXECUTABLE=/ruta/chrome node --test tests/ui/compact-ticket-cards.ui.test.mjs tests/ui/projects-admin.ui.test.mjs tests/ui/portfolio-cards-ticket.ui.test.mjs tests/ui/qa-integral.ui.test.mjs tests/ui/ticket-age-hierarchy.ui.test.mjs
python3 supabase/tests/pre_pwa_card_operations_local.py --pg-bin /ruta/postgresql/17/bin --runtime-lib /ruta/librerias --scenario clean
npm run build
```

## Revisión visual

[Galería antes/después](GALLERY.md), [manifiesto base](before-captures.json) y [manifiesto final](after-captures.json). Capturas e inspección real a **320/390/834/1440 px en claro/oscuro**, tanto tarjetas como diálogos nuevos. Se conserva el diseño compacto: avatares de iniciales, edad Hoy/1d/Nd, checklist de 30 px, ausencia de checkbox/microacciones permanentes y controles de selección/arrastre intactos. El menú contextual transitorio no añade altura a las tarjetas. El formulario conserva su contador y botones fuera del contenido desplazable; el diálogo de duplicación se ajusta al viewport.

Autovaloración: jerarquía **9/10**, densidad **8.5/10**, alineación **9/10**, legibilidad **9/10**, responsive **8/10**; global **8.7/10**. No es una autoaprobación para publicar: el formulario sigue siendo largo, la selección múltiple nativa exige usar sus gestos/teclas y los nombres extensos se truncan. Kanban/Tabla y el detalle con cabecera larga requieren desplazamiento interno. Estos límites quedan visibles en las capturas.

## Riesgos y activación pendiente

1. **No desplegar aún.** Las RPC/tablas/bucket nuevos no se han aplicado en producción. El PR necesita auditoría y autorización explícita posterior de migración y despliegue. La rama tiene auto-deploy de Vercel deshabilitado específicamente en vercel.json; no cambia main ni las demás ramas.
2. **Storage no tiene transacción distribuida con PostgreSQL.** Se garantiza atomicidad de registros visibles después de cargar todos los objetos. Una caída o cierre puede dejar staging privado sin enlazar; la cancelación durable permite limpiar. Si su borrado falla se mantiene el ID pendiente para repetirlo. No se añadió un cron ni se borra ninguna tarjeta como compensación.
3. **Validación binaria alojada pendiente.** Se probaron cliente/transportes simulados y metadata real en PostgreSQL. Falta verificar el contrato de bytes del servicio Storage real con el backend auditado. La comparación SHA-256 de reintentos se ejecuta en el cliente; no se presenta como prueba criptográfica servidor-a-servidor del archivo original.
4. Un adjunto histórico con tamaño/MIME desconocido, más de cuatro archivos o total superior a 2,5 MB bloquea la copia con error, sin omitir archivos ni adivinar metadata. Después de recarga con uploads incompletos hay que cancelar y volver a seleccionar los archivos.
5. Antes de una futura activación debe revisarse el drift de la base alojada y el antecedente externo de PR #15, sin incluir esa PR en esta rama. Realtime alojado y recorridos reales de cliente siguen fuera de esta validación. Las vulnerabilidades ya reportadas por npm ci no se corrigen actualizando dependencias dentro de este cambio.

[Archivos modificados](CHANGED_FILES.md). SHA y URL del único PR se entregan al crear el commit; el informe no pretende contener su propio SHA autorreferente.
