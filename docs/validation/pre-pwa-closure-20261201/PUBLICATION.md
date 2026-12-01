# Procedimiento de publicación: PR #15 y luego PR #16

**Cada paso con escritura requiere autorización explícita del usuario.** Producción: `xsxdpaiivklqeudgqoqf`. Vercel publica `main` automáticamente y `main` no está protegida.

## Por qué en este orden

1. **El PR #15 va primero.** Lleva la historia real (25 versiones) y la correctiva `20261201160000`, que el CLI exige antes que `20261201173018` porque no admite versiones intercaladas.
2. **En el PR #16, la base de datos va antes que el frontend.** «Nuevo ticket» usa `prepare/commit_card_operation`: si el frontend llega antes, no se pueden crear tickets. La migración es aditiva y compatible con el frontend actual.
3. **Los tickets no se pueden borrar.** Las pruebas de humo crean registros permanentes; deben usar datos QA identificables y autorizados.

## Fase 0: comprobaciones previas (solo lectura)

- `schema_migrations` = 25 versiones; la última es `20261130214035`.
- `supabase db push --remote --dry-run` desde `main` + PR #15 debe listar **solo** `20261201160000_remove_seeded_dismissal_bypass.sql` (verificado el 01/12/2026).
- Línea base 29/43/75 idéntica (`.agent-coordination/pre-pwa-audit-20261201/baseline-29.sql`).
- El bucket `card-operation-files` no existe.
- Copia de seguridad o PITR confirmada y hora de corte anotada.
- Sesión superadmin disponible y ventana de baja actividad.

## Fase 1: PR #15

1. Marcar el PR #15 como listo y hacer merge a `main`. Vercel redespliega sin cambios de frontend.
2. `supabase db push --remote --dry-run` → solo `20261201160000`. Después, `supabase db push --remote`.
3. **Verificación (solo lectura):**
   - 26 versiones;
   - `guard_request_classification` y `log_request_event` sin `current_setting`;
   - `dismiss_seeded_test_request` no existe;
   - la restricción conserva `test_record_dismissed`;
   - REQ26-002…005 y sus 4 eventos sin cambios;
   - 29/43/75 idénticos.
4. **Si falla:** el `db push` es transaccional, así que un fallo no cambia nada. Si algo falla tras aplicarse, se crea una migración nueva; **nunca** se reintroduce la variable de sesión.

## Fase 2: PR #16

1. Tras el merge del PR #15, GitHub cambia la base del PR #16 a `main`. Comprobar que el diff solo contiene el PR #16.
2. **Primero la base de datos:**
   - `supabase db push --remote --dry-run` → solo `20261201173018_pre_pwa_card_operations.sql`;
   - después, `supabase db push --remote`.
3. **Verificación (solo lectura):**
   - 27 versiones;
   - bucket `card-operation-files` privado, de 2.500.000 B;
   - políticas `card_operation_*` presentes;
   - triggers `guard_card_operation_object` y `card_operation_final_size` presentes;
   - `prepare/commit/cancel/expire` concedidas solo a `authenticated`;
   - 29/43/75 idénticos.
4. Merge del PR #16: Vercel publica el frontend. Anotar la versión servida.
5. **Prueba de humo autorizada** (superadmin real y datos QA identificables):
   - «Nuevo ticket» con 2 responsables y un adjunto pequeño: 2 tarjetas, con el adjunto descargable y el SHA-256 verificado;
   - duplicar esa tarjeta QA;
   - `node scripts/cleanup-card-staging.mjs` (superadmin) termina sin errores;
   - developer y viewer no ven «Duplicar» ni el alta múltiple;
   - 29/43/75 sin cambios.
6. **Si falla:**
   - Frontend: Vercel → «Promote» del despliegue anterior.
   - Base de datos, solo si hace falta y con el frontend anterior ya activo: aplicar `supabase/rollback/20261201173018_pre_pwa_card_operations_down.sql` (probado: conserva todos los datos y restaura las guardas y el flujo anterior).
   - Los tickets creados en la ventana son normales y no se borran.

## Después de publicar

- Limpieza de staging: un superadmin ejecuta `node scripts/cleanup-card-staging.mjs` con la frecuencia que se acuerde (idempotente).
- Retirar del `vercel.json` la excepción de despliegue de la rama del PR #16 cuando convenga. Es inocua tras el merge.
