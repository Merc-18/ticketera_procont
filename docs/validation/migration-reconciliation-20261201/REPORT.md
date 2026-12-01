# Reconciliación de migraciones y corrección de seguridad (PR #15)

- **Autor:** Claude Code (continúa el trabajo de Codex). **Fecha:** 01/12/2026 15:38, hora de Perú.
- **Producción:** `xsxdpaiivklqeudgqoqf`, solo lectura. No se aplicó ni se modificó nada.

## Historia reconciliada (25 remotas frente a 22 de main)

| Versión | Tratamiento en el repositorio |
|---|---|
| `20261130200823_purge_qa_ficticio_production_20261130_retry1` | **No-op documentado**. Es una purga de datos puntual ya aplicada. Su SQL exacto se conserva sin ejecutarse en [`applied-20261130200823_…sql`](applied-20261130200823_purge_qa_ficticio_production_20261130_retry1.sql). Las guardas que relajó de forma temporal se restauraron en la misma transacción y en producción son idénticas a las de `main`. |
| `20261130214016_dismiss_seeded_test_requests` | El archivo es ahora el texto exacto aplicado en producción, con una cabecera de comentario añadida. El borrador anterior difería en un mensaje. |
| `20261130214035_allow_test_record_dismissal_event` | Idéntico byte a byte a producción. |

[Historia remota leída](production-schema-migrations-readonly.json). `supabase db push --remote --dry-run` contra producción lista **solo** `20261201160000_remove_seeded_dismissal_bypass.sql`.

## Corrección de seguridad: `20261201160000_remove_seeded_dismissal_bypass.sql`

- **S-1:** se elimina la excepción por la variable de sesión `app_private.dismiss_seeded_test_request`. Cualquier sesión podía fijarla sin privilegios para omitir validaciones de clasificación, incluso al aprobar, y registrar `test_record_dismissed`. `guard_request_classification` y `log_request_event` recuperan el texto exacto de su última versión en `main`.
- **S-2:** se elimina la RPC puntual `dismiss_seeded_test_request`. REQ26-002…005 ya están rechazadas, con 1 evento auditado cada una.
- **S-4:** se restauran «Subproyecto requerido para aceptar» y «…estudio activo», que `src/lib/supabase-errors.ts` traduce por coincidencia exacta. No hace falta cambiar el frontend.
- **Solo DDL.** Se conserva `test_record_dismissed` en la restricción.

## Pruebas (PostgreSQL 17 aislado, sin TCP ni datos reales): **6/6 PASS**

Script: [`supabase/tests/seeded_dismissal_reconciliation_local.py`](../../../supabase/tests/seeded_dismissal_reconciliation_local.py). Resultados: [`postgres17-local-results.txt`](postgres17-local-results.txt).

1. El repositorio contiene 25 versiones previas a la correctiva.
2. Se reproduce el riesgo S-1 antes de la correctiva.
3. Las huellas de solicitudes y eventos son idénticas tras aplicar la correctiva.
4. Desaparecen la excepción y la RPC, y se conservan la restricción y los mensajes.
5. Prueba negativa: con la variable fijada, la decisión sin código se rechaza.
6. La instalación limpia de las 26 migraciones funciona sin errores.

## Publicación

Primero el PR #15 y la correctiva; después el PR #16, que va apilado sobre esta rama. Ver `docs/validation/pre-pwa-closure-20261201/PUBLICATION.md` en el PR #16.
