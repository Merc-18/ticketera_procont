# Revalidación del refinamiento de tarjetas — 30/11/2026

Ejecutor: Codex, sin Claude. Copia independiente de GitHub; checkout original y cambios ajenos conservados. Sin acceso de escritura a Supabase ni cambios de datos.

## Procedencia y alcance

El refinamiento solicitado ya estaba integrado mediante el [PR #7](https://github.com/Merc-18/ticketera_procont/pull/7), merge normal `819f3fbdac0b0b8c7f77c9eb7a05dab8ba4f97b0`, con primer padre exactamente `7cf700390310fd0d6622806451de18034e03944e`. Se revisó su implementación y se volvió a ejecutar la validación el 30/11. No se duplica ni se revierte esa entrega.

Esta revalidación detectó una dependencia del día de ejecución en `ticket-age-hierarchy.ui.test.mjs`: sus fixtures y aserciones son del 27/11, pero `setFixedTime(new Date())` usaba el día actual. El 30/11, el resultado correcto de la aplicación es 61d, mientras el test esperaba 58d. Se fija únicamente el reloj del navegador de esa suite al 27/11/2026 12:00 de Lima, conservando temporizadores y animaciones. Se crea también el directorio de evidencias antes de escribir el manifiesto de cierre, para que un fallo previo no provoque un segundo error ENOENT.

No cambia código de aplicación, cálculo civil de Lima, RPC, contratos, dependencias, lockfile o dataset QA. La primera regresión fallida se conserva como evidencia del defecto de prueba; no se cuenta como aprobada.

## Inspección visual y funcional

Se generaron nuevamente capturas del código base `7cf7003` y de la implementación publicada usando React/Vite/Chromium reales con Auth/REST ficticios locales y red externa bloqueada. Se abrieron las ocho capturas finales de 320, 390, 834 y 1440 px en claro/oscuro, la tarjeta anterior y el modo de selección a 320 px. La aprobación incluye inspección visual, además de geometría automática.

- Avatares únicos por usuario, iniciales circulares, nombres completos en tooltip/aria-label y sin nombres visibles repetidos.
- Sin checkbox permanente. Seleccionar cambia clic/Enter/Espacio a selección; borde discreto, contador y Cancelar/Escape restablecen el modo normal. Se preservan prioridad/archivado, permisos, errores y protección durante envío.
- Hoy/1d/2d/15d neutros y pequeños, alineados con prioridad; explicación completa accesible. Sin cambiar `projects.created_at` ni días civiles de Lima.
- Checklist real con barra proporcional de 30 px; edición discreta con objetivo de 44×44 px y avatares alineados. Sin controles superpuestos dentro de las tarjetas.
- Altura media de las cuatro tarjetas activas: 186,75 px en los cuatro anchos. Base: 219,5 px a 320 y 197,5 px en los otros anchos. El Kanban mantiene desplazamiento horizontal por fases.

| Dimensión | Nota | Justificación |
|---|---|---|
| Jerarquía visual | 9/10 | Título y prioridad reconocibles; jerarquía de producto/subproducto/proyecto secundaria sin ruido repetido. |
| Densidad de información | 9/10 | Edad, iniciales y progreso compactos conservan sus datos; altura de tarjeta proporcionada. |
| Consistencia de alineación | 9/10 | Prioridad/edad y contador/avatares/edición se mantienen alineados sin cruces de anillos. |
| Legibilidad | 8/10 | Ambos temas son legibles; nombres y jerarquías largas requieren tooltip/detalle, especialmente en móvil. |
| Responsive | 9/10 | Sin overflow del documento ni controles cruzados a 320/390/834/1440; navegación horizontal del Kanban y barra masiva temporal. |

[Galería antes/después versionada](../card-refinement-20261127/GALLERY.md). Las nuevas capturas, manifiestos y logs del 30/11 se conservan en `.agent-artifacts/card-refinement-revalidation-20261130/` del checkout original, separados de las evidencias históricas. No se suman ejecuciones repetidas.

## Validación ejecutada el 30/11

| Comprobación | Resultado |
|---|---|
| `node --test tests/*.test.mjs` | 215 PASS, 0 FAIL |
| Regresión UI completa, tras fijar el reloj | 168 PASS, 0 FAIL, 6 SKIP; 174 casos |
| Focalizadas de tarjetas | 14 PASS, incluidas en la regresión completa |
| Focalizadas de antigüedad tras corregir el arnés | 8 PASS, incluidas en la regresión completa |
| Capturas base `7cf7003` | 8 escenarios PASS |
| `npm run build` (TypeScript + Vite) | PASS |
| Diff de aplicación/backend/lockfile/dataset respecto al merge #7 | Sin cambios |

Antes del PR de revalidación se confirmó el check Vercel SUCCESS de `819f3fb` y el portal público HTTP 200 con versión `202611271138`, todos sus JS/CSS HTTP 200 y cero errores JS/recursos. El SHA, check y versión posteriores al nuevo merge se registran en el recibo local de publicación y la entrega final, evitando una referencia circular dentro del propio commit.

## Límites

Las operaciones masivas y los roles se recorren contra fixtures locales: no constituyen E2E autenticado en producción. La comprobación pública de Vercel usa solo GET del portal y recursos estáticos, bloqueando solicitudes externas del navegador. Los seis SKIP históricos permanecen pendientes. No se ejecuta SQL, migraciones, seeds ni escrituras alojadas.
