-- Texto aplicado en producción el 30/11/2026 (supabase_migrations.schema_migrations, versión 20261130214016).
-- Sustituye al borrador del PR: difería solo en comentarios y en un mensaje. La excepción de sesión y la RPC
-- se retiran en 20261201160000_remove_seeded_dismissal_bypass.sql; no editar esta versión ya aplicada.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.guard_request_classification() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE sys public.catalog_systems; code text; code_changed boolean; cleanup_allowed boolean;
BEGIN
  cleanup_allowed := current_setting('app_private.dismiss_seeded_test_request', true) = OLD.id::text;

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
    IF NOT FOUND THEN RAISE EXCEPTION 'El código no corresponde al estudio de la solicitud' USING ERRCODE='22023'; END IF;
  END IF;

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

  IF OLD.status='pending' AND NEW.status<>'pending' AND NEW.studio_id IS NOT NULL
     AND NOT cleanup_allowed THEN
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
        RAISE EXCEPTION 'Subproyecto requerido para aprobar' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION app_private.log_request_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF current_setting('app_private.dismiss_seeded_test_request', true) = OLD.id::text
     AND OLD.status='pending' AND NEW.status='rejected' THEN
    PERFORM app_private.board_event(NEW.id,'test_record_dismissed',
      jsonb_build_object('request_number',NEW.request_number,'reason',NEW.public_rejection_reason,
        'classification_preserved',true,'cleanup','authorized_seeded_test_cleanup'));
  ELSIF TG_OP = 'INSERT' THEN
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), 'submitted', jsonb_build_object('request_number', NEW.request_number));
  ELSIF OLD.status = 'pending' AND NEW.status IN ('approved','rejected') THEN
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), NEW.status, jsonb_build_object('studio_code_id', NEW.studio_code_id,
        'subsystem_id', NEW.subsystem_id, 'area_id', NEW.area_id, 'subarea_id', NEW.subarea_id,
        'project_id', NEW.project_id, 'rejection_reason', NEW.rejection_reason));
  ELSIF ROW(NEW.requester_name, NEW.requester_area) IS DISTINCT FROM ROW(OLD.requester_name, OLD.requester_area)
        AND NEW.classified_at IS NOT DISTINCT FROM OLD.classified_at THEN
    INSERT INTO public.request_events(request_id, actor_id, action, details)
      VALUES (NEW.id, auth.uid(), 'requester_corrected', jsonb_build_object(
        'previous_requester_name', OLD.requester_name, 'previous_requester_area', OLD.requester_area));
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.dismiss_seeded_test_request(p_request_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.requests; expected_ok boolean := false;
BEGIN
  PERFORM app_private.require_role(ARRAY['superadmin']);
  SELECT * INTO r FROM public.requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR r.status<>'pending' OR r.project_id IS NOT NULL
     OR r.studio_id <> '15dd782b-ffff-4918-ae75-4f0b36540bd1'::uuid
     OR r.origin <> 'Interno' OR r.studio_code_id IS NOT NULL THEN
    RAISE EXCEPTION 'El registro no coincide con un caso de prueba pendiente autorizado' USING ERRCODE='42501';
  END IF;

  expected_ok := CASE r.request_number
    WHEN 'REQ26-002' THEN r.requester_name='QA E2E Quipu'
      AND r.title='[QA-E2E-20261119-QUIPU] Prueba controlada de Ticketera.'
      AND r.system_id='e8f06d70-1ef6-45a1-a034-f5a7974ce303'::uuid
      AND r.description='Ticket ficticio para validar autenticación Quipu, creación, número REQ, tablero y aislamiento de identidad. No corresponde a una incidencia real.'
    WHEN 'REQ26-003' THEN r.requester_name='QA E2E QuipuFac'
      AND r.title='[QA-E2E-20261119-QUIPUFAC] Prueba controlada de Ticketera.'
      AND r.system_id='d772aace-6e95-4b92-b259-fbf26e020ef4'::uuid
      AND r.description='Ticket ficticio para validar autenticación QuipuFac, creación, número REQ, tablero y aislamiento de cuenta empresarial. No corresponde a una incidencia real.'
    WHEN 'REQ26-004' THEN r.requester_name='Pepito'
      AND r.title='Error' AND r.description='Error'
      AND r.system_id='d772aace-6e95-4b92-b259-fbf26e020ef4'::uuid
    WHEN 'REQ26-005' THEN r.requester_name='Marco'
      AND r.title='Error' AND r.description='error'
      AND r.system_id='cd66ecdd-344f-4b65-95ab-deb561f6953f'::uuid
      AND r.subsystem_id='3d8198dc-71ea-4cea-bc0c-3c94c42cc4b6'::uuid
    ELSE false
  END;
  IF NOT expected_ok THEN
    RAISE EXCEPTION 'La huella del registro no coincide; no se modificó' USING ERRCODE='42501';
  END IF;

  PERFORM set_config('app_private.dismiss_seeded_test_request',r.id::text,true);
  UPDATE public.requests
    SET status='rejected',
        public_rejection_reason='Registro de prueba interno retirado durante la preparación operativa de Ticketera Procont.',
        rejection_reason='Registro de prueba interno retirado durante la preparación operativa de Ticketera Procont.'
    WHERE id=r.id AND status='pending';
  PERFORM set_config('app_private.dismiss_seeded_test_request','',true);
END $$;

REVOKE ALL ON FUNCTION public.dismiss_seeded_test_request(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dismiss_seeded_test_request(uuid) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;