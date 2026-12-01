-- REVERSIÓN de 20261201173018_pre_pwa_card_operations (solo si falla la publicación; NO está en supabase/migrations).
-- Retira RPC, políticas y triggers nuevos y restaura las guardas previas. NO borra tablas, datos, bucket ni la restricción
-- de request_events: las tarjetas ya creadas son tickets normales y los historiales/copias quedan inertes y sin GRANT.
-- Requiere publicar antes el frontend anterior (Vercel: promover el despliegue previo). Probado en el stack local.
BEGIN;
DROP POLICY IF EXISTS card_operation_upload ON storage.objects;
DROP POLICY IF EXISTS card_operation_read ON storage.objects;
DROP POLICY IF EXISTS card_operation_cleanup ON storage.objects;
DROP TRIGGER IF EXISTS guard_card_operation_object ON storage.objects;
DROP TRIGGER IF EXISTS card_operation_final_size ON storage.objects;
DROP FUNCTION IF EXISTS public.prepare_card_operation(jsonb,uuid), public.commit_card_operation(uuid),
  public.cancel_card_operation(uuid), public.expire_card_operations(), public.card_operation_file_allowed(text,text),
  app_private.guard_card_operation_object(), app_private.enforce_card_operation_object(),
  app_private.validate_card_manual(jsonb,uuid[]);

-- app_private.board_project_guard ← 20261118000800_board_operations.sql
CREATE OR REPLACE FUNCTION app_private.board_project_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Projects and operational history cannot be purged' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.project_type <> 'development' OR NEW.status <> 'active' OR NEW.is_blocked THEN
      RAISE EXCEPTION 'New projects require one active Development flow' USING ERRCODE='23514';
    END IF;
    NEW.workflow_version:=2;
  ELSE
    IF NEW.workflow_version IS DISTINCT FROM OLD.workflow_version OR NEW.project_type IS DISTINCT FROM OLD.project_type THEN
      RAISE EXCEPTION 'Workflow identity is immutable; historical flows are preserved' USING ERRCODE='23514';
    END IF;
    IF ROW(NEW.status,NEW.priority,NEW.is_blocked,NEW.blocked_reason,NEW.blocked_since)
       IS DISTINCT FROM ROW(OLD.status,OLD.priority,OLD.is_blocked,OLD.blocked_reason,OLD.blocked_since)
       AND NOT app_private.board_context(NEW.id) THEN
      RAISE EXCEPTION 'Use an authorized board command' USING ERRCODE='42501';
    END IF;
  END IF;
  IF NEW.is_blocked AND app_private.normalize_requester_name(NEW.blocked_reason) IS NULL THEN
    RAISE EXCEPTION 'Blocking reason required' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END $$;
-- app_private.board_flow_guard ← 20261118000800_board_operations.sql
CREATE OR REPLACE FUNCTION app_private.board_flow_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.projects;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Existing flows and checklists cannot be removed' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.projects WHERE id=NEW.project_id FOR NO KEY UPDATE;
  IF TG_OP='INSERT' THEN
    IF p.workflow_version=2 AND (NEW.flow_type<>'development' OR NEW.current_phase<>'backlog' OR NEW.assigned_to IS NULL) THEN
      RAISE EXCEPTION 'New Development ticket requires a principal assignee and Backlog' USING ERRCODE='23514';
    END IF;
  ELSE
    IF ROW(NEW.project_id,NEW.flow_type) IS DISTINCT FROM ROW(OLD.project_id,OLD.flow_type) THEN
      RAISE EXCEPTION 'Flow identity cannot change' USING ERRCODE='23514';
    END IF;
    IF NEW.progress IS DISTINCT FROM OLD.progress THEN
      RAISE EXCEPTION 'Legacy progress is read-only; phase and checklist progress are separate' USING ERRCODE='42501';
    END IF;
    IF ROW(NEW.current_phase,NEW.assigned_to) IS DISTINCT FROM ROW(OLD.current_phase,OLD.assigned_to)
       AND NOT app_private.board_context(p.id) THEN
      RAISE EXCEPTION 'Use an authorized board command' USING ERRCODE='42501';
    END IF;
    IF p.is_blocked AND NEW.current_phase IS DISTINCT FROM OLD.current_phase THEN
      RAISE EXCEPTION 'Blocked work cannot change phase or finish' USING ERRCODE='23514';
    END IF;
    IF p.is_blocked AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
       AND NOT app_private.has_role(ARRAY['superadmin','admin']) THEN
      RAISE EXCEPTION 'Only administrators may reassign blocked work' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
-- public.reserve_board_evidence ← 20261118000800_board_operations.sql
CREATE OR REPLACE FUNCTION public.reserve_board_evidence(p_project_id uuid,p_upload_key uuid,p_file_name text,p_size_bytes bigint,p_mime_type text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.requests; g app_private.request_attachment_grants; capability uuid:=gen_random_uuid();
  n bigint; reserved_bytes numeric; legacy_bytes numeric; rid uuid;
BEGIN
  PERFORM app_private.require_role(ARRAY['superadmin','admin','developer']);
  SELECT request_id INTO rid FROM public.projects WHERE id=p_project_id AND status<>'deleted' FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ticket unavailable' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM public.requests WHERE id=rid FOR UPDATE;
  IF p_upload_key IS NULL OR p_file_name IS NULL OR length(btrim(p_file_name)) NOT BETWEEN 1 AND 200
      OR position('/' IN p_file_name)>0 OR position(chr(92) IN p_file_name)>0
      OR p_file_name ~ '[[:cntrl:]]' OR p_size_bytes IS NULL OR p_size_bytes NOT BETWEEN 0 AND 2500000
      OR NOT coalesce((SELECT p_mime_type=ANY(allowed_mime_types) FROM storage.buckets
        WHERE id='request-attachments' AND public=false AND file_size_limit=2500000),false) THEN
    RAISE EXCEPTION 'Invalid attachment metadata' USING ERRCODE='22023';
  END IF;
  SELECT * INTO g FROM app_private.request_attachment_grants
    WHERE request_id=r.id AND upload_key=p_upload_key;
  IF FOUND THEN
    IF g.internal_actor_id IS DISTINCT FROM auth.uid() OR g.expires_at<=clock_timestamp() THEN
      RAISE EXCEPTION 'Evidence reservation unavailable' USING ERRCODE='42501'; END IF;
    IF ROW(g.file_name,g.mime_type,g.size_bytes) IS DISTINCT FROM
        ROW(btrim(p_file_name),p_mime_type,p_size_bytes) THEN
      RAISE EXCEPTION 'Upload key already bound to different metadata' USING ERRCODE='23505';
    END IF;
  ELSE
    -- Unknown historical sizes require review, never an assumed zero-byte value.
    IF EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id='request-attachments'
        AND split_part(o.name,'/',1)=r.id::text
        AND NOT EXISTS (SELECT 1 FROM app_private.request_attachment_grants a WHERE a.object_name=o.name)
        AND coalesce(o.metadata->>'size','') !~ '^[0-9]{1,18}$') THEN
      RAISE EXCEPTION 'Historical attachment size requires review' USING ERRCODE='23514';
    END IF;
    -- Count reservations plus legacy objects; uploaded reserved paths count once.
    SELECT (SELECT count(*) FROM app_private.request_attachment_grants WHERE request_id=r.id)
      + (SELECT count(*) FROM storage.objects o WHERE o.bucket_id='request-attachments'
        AND split_part(o.name,'/',1)=r.id::text AND NOT EXISTS
          (SELECT 1 FROM app_private.request_attachment_grants a WHERE a.object_name=o.name)) INTO n;
    SELECT coalesce(sum(size_bytes),0) INTO reserved_bytes
      FROM app_private.request_attachment_grants WHERE request_id=r.id;
    SELECT coalesce(sum((o.metadata->>'size')::bigint),0) INTO legacy_bytes
      FROM storage.objects o WHERE o.bucket_id='request-attachments' AND split_part(o.name,'/',1)=r.id::text
        AND NOT EXISTS (SELECT 1 FROM app_private.request_attachment_grants a WHERE a.object_name=o.name);
    IF n>=4 OR reserved_bytes+legacy_bytes+p_size_bytes>2500000 THEN
      RAISE EXCEPTION 'Attachment count or combined byte limit reached' USING ERRCODE='23514';
    END IF;
    INSERT INTO app_private.request_attachment_grants(id,request_id,upload_key,file_name,mime_type,
        size_bytes,object_name,expires_at,internal_actor_id)
      VALUES(capability,r.id,p_upload_key,btrim(p_file_name),p_mime_type,p_size_bytes,
        r.id::text||'/'||capability::text||'-'||regexp_replace(btrim(p_file_name),'[^A-Za-z0-9._-]','_','g'),
        clock_timestamp()+interval '30 minutes',auth.uid()) RETURNING * INTO g;
    PERFORM app_private.board_event(r.id,'evidence_reserved',jsonb_build_object('upload_key',p_upload_key,'file_name',g.file_name,'size_bytes',g.size_bytes));
  END IF;
  RETURN jsonb_build_object('bucket','request-attachments','path',g.object_name,
    'mime_type',g.mime_type,'size_bytes',g.size_bytes,'expires_at',g.expires_at);
END $$;

DROP FUNCTION IF EXISTS app_private.validate_card_copy_classification(jsonb,uuid,uuid), app_private.card_copy_authorized(uuid);
REVOKE ALL ON public.card_attachment_copies, public.card_comment_history FROM authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
