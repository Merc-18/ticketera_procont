# PRE-PWA — Features, creación por responsable y duplicación

Decisión del usuario: 01/12/2026, 12:21 Perú. Base main `f46024bc43cb4e7e173e69d981da3f9e16f0c7d1`. Esta especificación sustituye la denominación Proyecto y las restricciones anteriores que impedían preparar migraciones locales. **Entrega para auditoría: un PR sin merge ni despliegue. PWA suspendida; PR #15 excluida.**

## Terminología y compatibilidad

Producto → Subproducto → Features → Ticket → Checklist. Singular **Feature**, módulo **Features**. `catalog_systems`, `catalog_subsystems`, `portfolio_initiatives`, `public.projects` y `checklist_items` conservan nombres, IDs, asociaciones y RPC existentes. Una fila de `public.projects` es un Ticket, no una Feature. Se corrigen etiquetas antiguas que confundían esos registros; las métricas de tickets siguen contando tickets. Portafolio continúa exclusivamente como padre técnico.

Tarjetas: título, Producto y Feature opcionales sin placeholders, prioridad, edad civil Lima desde la nueva creación, checklist de 30 px y avatar de iniciales. Sin nombres duplicados, Subproducto visible en tarjeta, vencimientos, lápiz, checkbox permanente ni un botón de duplicar permanente. Duplicar está en menú contextual (clic secundario, tecla de menú/Shift+F10, Escape) y en el detalle. Se conserva selección múltiple y arrastre.

## Creación manual

Solo admin/superadmin activos, los mismos roles que ya ofrecían Nuevo ticket. Se eligen entre 1 y 50 responsables activos con edición; el servidor deduplica y valida **todos** antes de crear. Cada responsable recibe exactamente un Ticket distinto, su request interno soporte, su flujo, checklist, observaciones y objetos de Storage propios. La tarjeta no tiene varios responsables por este mecanismo. El formulario muestra el número antes de confirmar y permite notas/checklist inicial además de los campos anteriores.

El modo «Originado por cliente» registra datos nuevos desde personal interno, como antes; no consume una solicitud pendiente existente ni añade client_request_links. Su lote conserva la clasificación y validaciones de la RPC de alta anterior. El modo interno no inventa datos del cliente. Portal público, aprobación de solicitudes existentes/M20 y sus responsables únicos no se multiplican.

## Duplicación

Solo admin/superadmin activos; se conserva el mismo límite de creación de tarjetas desde Board, sin ampliar permisos de developer/viewer. El servidor toma un snapshot del origen al preparar: título, descripción, clasificación por IDs, Feature y padre técnico, prioridad, estado/bloqueo, todas las fases y flujos existentes, observaciones y checklist incorporado con su contenido y marca de completado. Conservar un estado copiado no implica que ocurriera otra transición real: no se copian eventos de fase/cierre/archivo. También se admite origen histórico con varios flujos válidos; todo responsible del nuevo flujo queda NULL. El esquema vigente no tiene responsables por ítem de checklist, por tanto no se inventan ni copian esos campos.

La copia obtiene UUID, INT, request/flow/checklist/file IDs y created_at nuevos; no copia tracking_token, request_access, client_request_links, permisos, notificaciones ni eventos anteriores. Un origen cliente produce una copia **Interno/INT**, no otra solicitud visible en el portal. Los comentarios se guardan en `card_comment_history`, separados de comentarios nuevos y auditoría, con autor visible, fecha, ID de origen y contenido originales. Copiar otra copia conserva esa primera procedencia. No se insertan comentarios atribuidos a sus autores ni se emiten menciones nuevas por ese contenido. Los adjuntos se descargan con permisos existentes y se suben a objetos nuevos; nunca se mueve o borra el original. Las observaciones y checklist nuevos se editan independientemente.

## Protocolo de atomicidad y fallos

1. `prepare_card_operation(payload,key)` autentica/autoriza, normaliza responsables, valida contenido y clasificación, captura el snapshot y reserva manifiesto y rutas nuevas. **No crea tickets.** La misma clave/actor/payload devuelve la misma operación; cambiar payload con esa clave se rechaza. Operación privada, vinculada al actor y con plazo de 24 horas.
2. El cliente carga cada objeto reservado en el bucket **privado** `card-operation-files`, sin upsert. Una respuesta perdida se resuelve leyendo el objeto y comparando SHA-256 en el cliente; no se sobrescribe. Copias por responsable usan objetos independientes. El trigger de Storage valida reserva, actor, vigencia, tamaño real/MIME y serializa con commit/cancel. Sin políticas UPDATE ni borrado de objetos confirmados. Los límites existentes 4 archivos/2.500.000 bytes siguen aplicándose y cuentan también las copias en futuras subidas ordinarias.
3. `commit_card_operation(id)` bloquea la operación, revalida todos los responsables/catálogos pertinentes y exige todos los objetos completos antes de insertar. Una única transacción crea el lote entero, contenido, enlaces y nueva auditoría de la operación real. Un error, aun en la última tarjeta, revierte todos los registros del lote. Commit concurrente/repetido devuelve los mismos IDs y números. No hay compensación por borrado de tarjetas.
4. El ID pendiente se conserva en sessionStorage (sin payload/tokens). Tras respuesta incierta o recarga se recupera la constancia antes de permitir otra intención. El formulario congela el payload durante el reintento. Tras recarga con archivos incompletos se debe cancelar y volver a seleccionar los archivos; no se crea otro lote silenciosamente.
5. Cancelar bloquea y marca la operación primero, luego elimina solo staging propio cancelado. Si el commit ya ocurrió devuelve su constancia y no borra nada. Si falla la limpieza conserva el ID y permite repetirla. Cerrar la pestaña puede dejar objetos privados no enlazados: requieren cancelación/limpieza posterior; nunca son tarjetas parciales ni objetos públicos. No se añade un cron de limpieza ni una escritura remota.

Storage binario y PostgreSQL no comparten transacción distribuida: la atomicidad garantizada es la de **registros visibles**, condicionada a la existencia previa de todos los objetos inmutables. No se promete rollback físico instantáneo del almacenamiento ante una caída. El protocolo conserva staging privado recuperable/limpiable. La nueva copia usa permisos internos; no reutiliza capacidades de cliente.

## Seguridad, conservación y activación

La migración añade tablas y RPC, sin UPDATE/DELETE de registros previos. RLS activa, permisos explícitos de lectura para perfiles internos activos, sin acceso de anon/service_role ni escritura directa de historial/manifiestos desde REST. Nuevas RPC SECURITY DEFINER siguen el patrón existente: actor autenticado con perfil activo, search_path vacío y EXECUTE revocado a PUBLIC/anon/service_role. La excepción de inserción para snapshots está en una tabla privada por txid+UUID; no se acepta un GUC controlado por el cliente. Las guardas ordinarias de creación y edición permanecen.

Conservar especialmente los 29 tickets migrados, 43 adjuntos y 75 comentarios históricos. No se ejecuta SQL contra producción. La validación usa equivalentes **sintéticos** con esas cantidades y fingerprints; no demuestra una nueva lectura de los conteos alojados.

Antes de una futura activación: auditoría independiente del PR; autorización explícita para la migración remota y despliegue; verificar drift de producción (incluido el antecedente externo de PR #15 sin integrarlo), contrato del servicio Storage real y recepción Realtime. Las RPC y el nuevo bucket todavía no existen por esta entrega en producción. Un adjunto histórico con tamaño/MIME desconocido o fuera de límites requiere revisión: no se adivina metadata ni se omite silenciosamente. La nueva interfaz no debe desplegarse antes del backend auditado.

Validación y limitaciones: [informe PRE-PWA](../validation/pre-pwa-20261201/REPORT.md).
