-- Corrección de seguridad (01/12/2026) tras la reconciliación de 20261130214016/214035.
-- 1. Elimina la excepción basada en la variable de sesión app_private.dismiss_seeded_test_request, que cualquier sesión
--    podía fijar sin privilegios para omitir validaciones de clasificación y registrar test_record_dismissed.
-- 2. Restaura los mensajes originales que traduce src/lib/supabase-errors.ts («…para aceptar», «…estudio activo»).
-- 3. Retira la RPC puntual public.dismiss_seeded_test_request (REQ26-002…005 ya están rechazadas y auditadas).
-- Solo DDL: no modifica solicitudes, eventos (se conservan los 4 test_record_dismissed) ni la restricción de acciones.
-- Las funciones se restauran con el texto exacto de su última definición en main:
--   guard_request_classification ← 20261123000300_internal_area_scope_and_card_preferences.sql; log_request_event ← 20261118000400_request_intake.sql.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.guard_request_classification() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE sys public.catalog_systems; code text; code_changed boolean;
BEGIN
  IF (OLD.studio_id IS NOT NULL AND NEW.studio_id IS DISTINCT FROM OLD.studio_id)
     OR (OLD.system_id IS NOT NULL AND NEW.system_id IS DISTINCT FROM OLD.system_id)
     OR (OLD.request_type_id IS NOT NULL AND ROW(NEW.request_type_id, NEW.title, NEW.description, NEW.urgent_requested)
          IS DISTINCT FROM ROW(OLD.request_type_id, OLD.title, OLD.description, OLD.urgent_requested)) THEN
    RAISE EXCEPTION 'La información original de la solicitud no se modifica' USING ERRCODE='23514';
  END IF;

  code_changed := NEW.studio_code_id IS DISTINCT FROM OLD.studio_code_id;
  IF ROW(NEW.studio_code_id, NEW.subsystem_id, NEW.area_id, NEW.subarea_id)
       IS DISTINCT FROM ROW(OLD.studio_code_id, OLD.subsystem_id, OLD.area_id, OLD.subarea_id)
     AND OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'La clasificación se fija con la decisión' USING ERRCODE='23514';
  END IF;

  IF NEW.studio_code_id IS NOT NULL THEN
    SELECT c.code INTO code FROM public.studio_codes c
      WHERE c.id=NEW.studio_code_id AND c.studio_id=NEW.studio_id AND c.is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'El código no corresponde al estudio activo' USING ERRCODE='22023'; END IF;
  END IF;

  -- Normaliza solo escrituras de clasificación. Un UPDATE ajeno a la clasificación
  -- no elimina asociaciones históricas existentes.
  IF code IS DISTINCT FROM 'PROCONT' AND
     (code_changed OR NEW.area_id IS DISTINCT FROM OLD.area_id OR NEW.subarea_id IS DISTINCT FROM OLD.subarea_id) THEN
    NEW.area_id := NULL;
    NEW.subarea_id := NULL;
    IF code_changed AND OLD.studio_code_id IS NOT NULL THEN
      SELECT c.code INTO code FROM public.studio_codes c WHERE c.id=OLD.studio_code_id;
      IF code='PROCONT' THEN NEW.requester_area := NULL; END IF;
    END IF;
  ELSIF code='PROCONT' AND (code_changed OR NEW.area_id IS DISTINCT FROM OLD.area_id OR NEW.subarea_id IS DISTINCT FROM OLD.subarea_id) THEN
    IF NEW.area_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.areas a
        WHERE a.id=NEW.area_id AND a.studio_id=NEW.studio_id AND a.parent_id IS NULL AND a.is_active) THEN
      RAISE EXCEPTION 'Área inválida para PROCONT' USING ERRCODE='22023';
    END IF;
    IF NEW.subarea_id IS NOT NULL AND (NEW.area_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.areas a
        WHERE a.id=NEW.subarea_id AND a.studio_id=NEW.studio_id AND a.parent_id=NEW.area_id AND a.is_active)) THEN
      RAISE EXCEPTION 'Subárea inválida para PROCONT' USING ERRCODE='22023';
    END IF;
    IF code_changed AND OLD.studio_code_id IS NOT NULL AND NEW.area_id IS NULL
       AND EXISTS (SELECT 1 FROM public.areas a WHERE a.studio_id=NEW.studio_id AND a.parent_id IS NULL AND a.is_active) THEN
      RAISE EXCEPTION 'Área requerida para PROCONT' USING ERRCODE='23514';
    END IF;
  END IF;

  IF OLD.status='pending' AND NEW.status<>'pending' AND NEW.studio_id IS NOT NULL THEN
    IF NEW.studio_code_id IS NULL THEN
      RAISE EXCEPTION 'Asignar el código interno del estudio antes de aceptar o rechazar' USING ERRCODE='23514';
    END IF;
    IF NEW.status='approved' THEN
      SELECT c.code INTO code FROM public.studio_codes c
        WHERE c.id=NEW.studio_code_id AND c.studio_id=NEW.studio_id AND c.is_active;
      IF code='PROCONT' AND NEW.area_id IS NULL AND EXISTS (SELECT 1 FROM public.areas a
          WHERE a.studio_id=NEW.studio_id AND a.parent_id IS NULL AND a.is_active) THEN
        RAISE EXCEPTION 'Área requerida para aceptar solicitudes del código PROCONT' USING ERRCODE='23514';
      END IF;
      SELECT * INTO sys FROM public.catalog_systems WHERE id=NEW.system_id;
      IF NEW.subsystem_id IS NULL AND sys.requires_subproject AND EXISTS
          (SELECT 1 FROM public.catalog_subsystems WHERE system_id=NEW.system_id AND is_active) THEN
        RAISE EXCEPTION 'Subproyecto requerido para aceptar' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION app_private.log_request_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), 'submitted', jsonb_build_object('request_number', NEW.request_number));
  ELSIF OLD.status = 'pending' AND NEW.status IN ('approved','rejected') THEN
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), NEW.status, jsonb_build_object('studio_code_id', NEW.studio_code_id,
        'subsystem_id', NEW.subsystem_id, 'area_id', NEW.area_id, 'subarea_id', NEW.subarea_id,
        'project_id', NEW.project_id, 'rejection_reason', NEW.rejection_reason));
  ELSIF ROW(NEW.requester_name, NEW.requester_area) IS DISTINCT FROM ROW(OLD.requester_name, OLD.requester_area)
        AND NEW.classified_at IS NOT DISTINCT FROM OLD.classified_at THEN  -- la clasificación ya se registra aparte
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), 'requester_corrected', jsonb_build_object(
        'previous_requester_name', OLD.requester_name, 'previous_requester_area', OLD.requester_area));
  END IF;
  RETURN NEW;
END $$;

DROP FUNCTION IF EXISTS public.dismiss_seeded_test_request(uuid);

NOTIFY pgrst,'reload schema';
COMMIT;
