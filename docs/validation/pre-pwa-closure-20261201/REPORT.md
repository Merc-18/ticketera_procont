# Cierre técnico PRE-PWA: PR #16 apilado sobre el PR #15

- **Autor:** Claude Code. Continúa el trabajo de Codex, que se quedó sin tokens. **Fecha:** 01/12/2026 15:49, hora de Perú.
- **Restricciones respetadas:** sin escritura en producción, sin migraciones remotas, sin merge ni despliegue. PWA suspendida. Los 29/43/75 no se tocan.

## Trabajo recuperado de Codex (conservado sin cambios funcionales)

Las tres funcionalidades aprobadas (Features, alta con varios responsables, duplicar) y las correcciones B-1, B-2, M-1, M-2, m-1 y m-3 de la iteración 2 (`31eeca4`), con su evidencia en `docs/validation/pre-pwa-iteration2-20261201/`. No se encontraron cambios locales sin commit de Codex. Los commits se conservan reaplicados sobre el PR #15 (`46c5c18`, `c8dac66`).

## Completado por Claude

| Pendiente | Resultado |
|---|---|
| Compatibilidad con el PR #15 | La rama está apilada sobre la reconciliación. El orden de versiones es `…160000` (correctiva) y después `…173018`, sin renombrar. |
| Anuncio duplicado | Hay una sola región `role=status` (`aria-live="polite"`) en «Nuevo ticket». El recuento de responsables queda asociado mediante `aria-describedby`. |
| **Storage real (stack Supabase local aislado: storage-api v1.96.0)** | Aparecieron tres defectos invisibles con stubs, ya corregidos. (1) El guard exigía `metadata` en `BEFORE INSERT`, pero storage-api la completa después. (2) El guard dependía de `auth.uid()`, pero storage-api escribe la fila final sin claims tras un INSERT de prueba con RLS. Ahora el actor se valida por `owner` y perfil activo, y el tamaño y el MIME con el trigger diferido `card_operation_final_size`, el mismo patrón que `procont_attachment_final_size` en producción. (3) La limpieza informaba éxito sin borrar: Storage solo elimina lo que el usuario puede leer y responde 200 aunque RLS lo filtre. |
| Limpieza de staging abandonado | RPC `expire_card_operations()` (solo superadmin): cancela los pendientes expirados y devuelve solo rutas sin copia confirmada. Borrado mediante la API de Storage. Lectura y borrado de superadmin limitados al staging `cancelled`. Cliente `cleanupAbandoned()`, que cuenta lo que Storage confirma como eliminado. Script operativo `scripts/cleanup-card-staging.mjs`. |
| Reversión | `supabase/rollback/20261201173018_pre_pwa_card_operations_down.sql`, fuera de `migrations/`. Probada con Storage real: conserva todos los datos, restaura las guardas de `main` y el frontend anterior sigue creando tickets y subiendo adjuntos. |

## Pruebas: reutilizadas y nuevas

| Prueba | Resultado | Origen |
|---|---|---|
| Storage real local: sesiones GoTrue, alta 2 responsables, duplicado, aislamiento, limpieza | **5/5 PASS** | Nueva (`storage-real-local-results.txt`) |
| Reversión con Storage real | **3/3 PASS** | Nueva (`rollback-local-results.txt`) |
| Arnés PostgreSQL 17 de Codex sobre la pila (27 migraciones) | **27/27 PASS** | Reutilizada; repetida porque cambió la migración (`postgres17-harness-results.txt`) |
| Reconciliación del PR #15 sobre la pila (instalación limpia de 27) | **6/6 PASS** | Nueva (`pr15-reconciliation-on-stack-results.txt`) |
| Node `card-operations` (limpieza, lotes, respuesta 200 filtrada) | **9/9 PASS** | 2 nuevas (`node-card-operations-results.txt`) |
| UI afectadas por «Nuevo ticket» (`compact-ticket-cards`, `portfolio-cards-ticket`, `qa-integral`, `ticket-age-hierarchy`, `boards-dashboard-checklists`) | **77/77 PASS** | Afectadas (`ui-affected-results.txt`) |
| Selector accesible: 3 clics, Espacio, 44 px, recuentos | **4/4 PASS** | Reutilizada del auditor (`selector-a11y-results.txt`) |
| `tsc` y `vite build` | PASS | `build-results.txt` |

No se repitieron, porque no les afectan estos cambios: la UI completa (217/0/6, `31eeca4`), las suites de cliente y la regresión de producción 29/43/75 (línea base de solo lectura de las 14:2x, sin escrituras posteriores).

## Pendientes reales

1. **Publicación:** requiere autorización explícita, copia de seguridad o PITR confirmada y una sesión superadmin. Ver [PUBLICATION.md](PUBLICATION.md).
2. **Storage alojado y E2E con perfiles reales:** solo tras publicar (prueba de humo de la fase 2). El stack local reproduce storage-api, GoTrue y PostgREST reales, pero no la infraestructura gestionada.
3. **Limpieza periódica:** sigue siendo manual (script). Hay que acordar quién la ejecuta y con qué frecuencia.
