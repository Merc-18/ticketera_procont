-- Reconciliación (01/12/2026): esta versión se aplicó en producción el 30/11/2026 como operación de datos puntual
-- (purga de filas «QA-FICTICIO»). Su SQL exacto se conserva, sin ejecutarse, en
-- docs/validation/migration-reconciliation-20261201/applied-20261130200823_purge_qa_ficticio_production_20261130_retry1.sql
-- (SHA-256 ddafc1c1a194a68dfc907d3cecde4da33d64c35906513516b20dbcf807078349).
-- Aquí es un no-op deliberado: el CLI no la reaplica en producción (la versión ya existe) y una instalación limpia
-- no debe repetir ni fallar por una limpieza histórica de datos. No reintroducir el SQL original.
SELECT 1;
