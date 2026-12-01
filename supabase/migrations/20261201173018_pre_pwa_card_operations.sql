-- PRE-PWA, prepared for local audit ONLY. Do not apply remotely without explicit authorization.
-- Additive: no UPDATE/DELETE of existing tickets, files, comments or audit rows.
BEGIN;
DO $migration$
DECLARE current_rule text;
BEGIN
 SELECT pg_get_expr(conbin,conrelid) INTO current_rule FROM pg_constraint WHERE conrelid='public.request_events'::regclass AND conname='request_events_action_check';
 IF current_rule IS NULL THEN RAISE EXCEPTION 'Request event constraint prerequisite missing'; END IF;
 ALTER TABLE public.request_events DROP CONSTRAINT request_events_action_check;
 EXECUTE 'ALTER TABLE public.request_events ADD CONSTRAINT request_events_action_check CHECK (('||current_rule||') OR action IN (''cards_created'',''card_duplicated''))';
 -- No history rewritten. Existing constraint expression is retained verbatim.
END $migration$;
CREATE TABLE app_private.card_operations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL REFERENCES public.users(id),
  intent_key uuid NOT NULL, command jsonb NOT NULL, snapshot jsonb NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','committed','cancelled')),
  result jsonb, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '24 hours',
  UNIQUE(actor_id,intent_key)
);
CREATE TABLE app_private.card_operation_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), operation_id uuid NOT NULL REFERENCES app_private.card_operations(id),
  copy_index integer NOT NULL, file_index integer NOT NULL, path text NOT NULL UNIQUE,
  name text NOT NULL, size_bytes bigint NOT NULL CHECK(size_bytes BETWEEN 0 AND 2500000), mime_type text NOT NULL,
  source_bucket text, source_path text, UNIQUE(operation_id,copy_index,file_index)
);
CREATE TABLE public.card_attachment_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id),
  file_id uuid NOT NULL UNIQUE REFERENCES app_private.card_operation_files(id),
  name text NOT NULL, bucket text NOT NULL DEFAULT 'card-operation-files' CHECK(bucket='card-operation-files'),
  path text NOT NULL UNIQUE, size_bytes bigint NOT NULL, mime_type text NOT NULL
);
CREATE INDEX card_attachment_copies_project ON public.card_attachment_copies(project_id);
CREATE TABLE public.card_comment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES public.projects(id),
  source_project_id uuid NOT NULL, source_comment_id uuid NOT NULL, source_author_id uuid, source_author_name text NOT NULL, source_ticket_number text NOT NULL,
  source_created_at timestamptz NOT NULL, content text NOT NULL,
  UNIQUE(project_id,source_project_id,source_comment_id)
);
CREATE INDEX card_comment_history_project ON public.card_comment_history(project_id);
CREATE TABLE app_private.card_copy_context (transaction_id bigint NOT NULL,project_id uuid NOT NULL,PRIMARY KEY(transaction_id,project_id));
ALTER TABLE app_private.card_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.card_operation_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.card_copy_context ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_attachment_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.card_comment_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.card_operations,app_private.card_operation_files,app_private.card_copy_context,
 public.card_attachment_copies,public.card_comment_history FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.card_attachment_copies,public.card_comment_history TO authenticated;
CREATE POLICY card_attachment_copy_read ON public.card_attachment_copies FOR SELECT TO authenticated
 USING(app_private.can_read_project(project_id));
CREATE POLICY card_comment_history_read ON public.card_comment_history FOR SELECT TO authenticated
 USING(app_private.can_read_project(project_id));

-- Separate private bucket: never relax the existing request-attachments policies/reservations.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 SELECT 'card-operation-files','card-operation-files',false,2500000,allowed_mime_types
 FROM storage.buckets WHERE id='request-attachments' AND NOT public;
DO $$ BEGIN IF NOT EXISTS(SELECT FROM storage.buckets WHERE id='card-operation-files' AND NOT public) THEN
 RAISE EXCEPTION 'Private evidence bucket prerequisite missing'; END IF; END $$;
CREATE FUNCTION public.card_operation_file_allowed(p_path text,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT app_private.has_role(ARRAY['superadmin','admin','developer','viewer']) AND EXISTS(
 SELECT 1 FROM app_private.card_operation_files f JOIN app_private.card_operations o ON o.id=f.operation_id WHERE f.path=p_path AND
 CASE p_action
 WHEN 'read' THEN ((o.state<>'committed' AND o.actor_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.card_attachment_copies a WHERE a.file_id=f.id AND app_private.can_read_project(a.project_id))
   -- storage-api solo borra lo que el usuario puede leer: superadmin ve únicamente staging cancelado para limpiarlo.
   OR (o.state='cancelled' AND app_private.has_role(ARRAY['superadmin'])))
 WHEN 'insert' THEN o.actor_id=auth.uid() AND o.state='pending' AND o.expires_at>clock_timestamp()
   AND app_private.has_role(ARRAY['superadmin','admin','developer'])
 WHEN 'delete' THEN (o.actor_id=auth.uid() OR app_private.has_role(ARRAY['superadmin'])) AND o.state='cancelled'
   AND NOT EXISTS(SELECT 1 FROM public.card_attachment_copies a WHERE a.file_id=f.id)
   AND app_private.has_role(ARRAY['superadmin','admin','developer'])
 ELSE false END);
$$;
REVOKE ALL ON FUNCTION public.card_operation_file_allowed(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.card_operation_file_allowed(text,text) TO authenticated;
CREATE POLICY card_operation_upload ON storage.objects FOR INSERT TO authenticated
 WITH CHECK(bucket_id='card-operation-files' AND public.card_operation_file_allowed(name,'insert'));
CREATE POLICY card_operation_read ON storage.objects FOR SELECT TO authenticated
 USING(bucket_id='card-operation-files' AND public.card_operation_file_allowed(name,'read'));
CREATE POLICY card_operation_cleanup ON storage.objects FOR DELETE TO authenticated
 USING(bucket_id='card-operation-files' AND public.card_operation_file_allowed(name,'delete'));
-- Storage real (storage-api) inserta la fila y completa metadata después, en la misma transacción. Por eso, igual que
-- procont_attachment_final_size en request-attachments: (1) BEFORE INSERT/UPDATE autoriza y serializa sin exigir metadata;
-- (2) una vez el objeto tiene tamaño es inmutable; (3) un trigger de restricción diferido valida tamaño y MIME finales.
CREATE FUNCTION app_private.guard_card_operation_object() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f app_private.card_operation_files; o app_private.card_operations;
BEGIN
 IF TG_OP='UPDATE' AND OLD.bucket_id='card-operation-files' AND (coalesce(OLD.metadata->>'size','')<>''
    OR ROW(NEW.bucket_id,NEW.name) IS DISTINCT FROM ROW(OLD.bucket_id,OLD.name)) THEN
   RAISE EXCEPTION 'Copied evidence is immutable' USING ERRCODE='42501'; END IF;
 IF NEW.bucket_id<>'card-operation-files' THEN RETURN NEW; END IF;
 SELECT * INTO f FROM app_private.card_operation_files WHERE path=NEW.name;
 SELECT * INTO o FROM app_private.card_operations WHERE id=f.operation_id FOR UPDATE;
 -- storage-api evalúa RLS con un INSERT de prueba que lleva el JWT (storage.can_insert_object) y escribe la fila final sin
 -- claims: el actor se comprueba con el owner del objeto (o auth.uid() si existe) y su perfil activo, no con la sesión.
 IF f.id IS NULL OR o.state<>'pending' OR o.expires_at<=clock_timestamp()
   OR o.actor_id IS DISTINCT FROM coalesce(auth.uid(),NEW.owner)
   OR NOT EXISTS(SELECT 1 FROM public.users u WHERE u.id=o.actor_id AND u.is_active AND u.role IN('superadmin','admin','developer')) THEN
   RAISE EXCEPTION 'Evidence staging unavailable' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_card_operation_object BEFORE INSERT OR UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION app_private.guard_card_operation_object();
CREATE FUNCTION app_private.enforce_card_operation_object() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE obj record; f app_private.card_operation_files;
BEGIN
 SELECT * INTO obj FROM storage.objects WHERE id=NEW.id AND bucket_id='card-operation-files';
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT * INTO f FROM app_private.card_operation_files WHERE path=obj.name;
 IF f.id IS NULL OR coalesce(obj.metadata->>'size','') !~ '^[0-9]{1,18}$' OR (obj.metadata->>'size')::bigint<>f.size_bytes
    OR obj.metadata->>'mimetype' IS DISTINCT FROM f.mime_type THEN
   RAISE EXCEPTION 'Evidence metadata mismatch' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER card_operation_final_size AFTER INSERT OR UPDATE ON storage.objects DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (NEW.bucket_id='card-operation-files') EXECUTE FUNCTION app_private.enforce_card_operation_object();

CREATE FUNCTION app_private.card_copy_authorized(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM app_private.card_copy_context WHERE transaction_id=txid_current() AND project_id=p_id);
$$;
-- Keep every ordinary creation/update rule; only the server's scoped copy transaction may insert a faithful snapshot.

CREATE OR REPLACE FUNCTION app_private.board_project_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Projects and operational history cannot be purged' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' AND app_private.card_copy_authorized(NEW.id) THEN RETURN NEW; END IF;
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

CREATE OR REPLACE FUNCTION app_private.board_flow_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.projects;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Existing flows and checklists cannot be removed' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.projects WHERE id=NEW.project_id FOR NO KEY UPDATE;
  IF TG_OP='INSERT' THEN
    IF NOT app_private.card_copy_authorized(p.id) AND p.workflow_version=2 AND (NEW.flow_type<>'development' OR NEW.current_phase<>'backlog' OR NEW.assigned_to IS NULL) THEN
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

CREATE FUNCTION app_private.validate_card_manual(p jsonb,assignees uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sy public.catalog_systems; sub uuid; parent uuid;
BEGIN
 PERFORM app_private.require_role(ARRAY['superadmin','admin']);
 PERFORM app_private.assert_payload(p,ARRAY['mode','title','description','priority','requester_name','requester_email',
 'initiative_id','initial_phase','studio_id','studio_code_id','system_id','subsystem_id','request_type_id','requested_priority','area_id','subarea_id','observations','checklist']);
 IF cardinality(assignees) NOT BETWEEN 1 AND 50 OR EXISTS(SELECT FROM unnest(assignees) a WHERE a IS NULL) THEN
  RAISE EXCEPTION 'Select 1 to 50 active assignees' USING ERRCODE='22023'; END IF;
 -- Lock all profiles in stable order before any creation; deactivation cannot interleave with commit.
 PERFORM 1 FROM public.users WHERE id=ANY(assignees) ORDER BY id FOR SHARE;
 IF EXISTS(SELECT FROM unnest(assignees) a WHERE NOT EXISTS(SELECT FROM public.users u WHERE u.id=a AND u.is_active AND u.role IN('superadmin','admin','developer'))) THEN
  RAISE EXCEPTION 'Assignee must be an active editor' USING ERRCODE='23514'; END IF;
 IF length(btrim(coalesce(p->>'title',''))) NOT BETWEEN 1 AND 300 OR length(btrim(coalesce(p->>'description',''))) NOT BETWEEN 1 AND 20000
 OR coalesce(p->>'priority','medium') NOT IN('low','medium','high','urgent') OR coalesce(p->>'mode','internal') NOT IN('internal','client') THEN
  RAISE EXCEPTION 'Invalid card content' USING ERRCODE='22023'; END IF;
 IF p->>'initial_phase' IS NOT NULL AND (NOT app_private.valid_phase('development',p->>'initial_phase') OR p->>'initial_phase'='done') THEN
  RAISE EXCEPTION 'Fase inicial inválida' USING ERRCODE='22023'; END IF;
 IF length(coalesce(p->>'observations',''))>10000 OR jsonb_typeof(coalesce(p->'checklist','[]'))<>'array'
 OR jsonb_array_length(coalesce(p->'checklist','[]'))>200 THEN RAISE EXCEPTION 'Invalid notes or checklist' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(coalesce(p->'checklist','[]')) c WHERE jsonb_typeof(c)<>'string' OR length(btrim(c#>>'{}')) NOT BETWEEN 1 AND 2000) THEN
  RAISE EXCEPTION 'Invalid checklist item' USING ERRCODE='22023'; END IF;
 IF nullif(p->>'initiative_id','') IS NOT NULL THEN
  SELECT portfolio_id INTO parent FROM public.portfolio_initiatives WHERE id=(p->>'initiative_id')::uuid AND is_active FOR SHARE;
  IF parent IS NULL THEN RAISE EXCEPTION 'Feature unavailable' USING ERRCODE='22023'; END IF;
 END IF;
 IF nullif(p->>'system_id','') IS NOT NULL THEN
  SELECT * INTO sy FROM public.catalog_systems WHERE id=(p->>'system_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Producto activo requerido' USING ERRCODE='22023'; END IF;
  sub:=nullif(p->>'subsystem_id','')::uuid;
  IF sub IS NOT NULL AND NOT EXISTS(SELECT FROM public.catalog_subsystems WHERE id=sub AND system_id=sy.id AND is_active) THEN
   RAISE EXCEPTION 'Subproducto inválido' USING ERRCODE='22023'; END IF;
  IF sub IS NULL AND sy.requires_subproject AND EXISTS(SELECT FROM public.catalog_subsystems WHERE system_id=sy.id AND is_active) THEN
   RAISE EXCEPTION 'Subproducto requerido' USING ERRCODE='22023'; END IF;
 ELSIF nullif(p->>'subsystem_id','') IS NOT NULL THEN RAISE EXCEPTION 'Producto requerido' USING ERRCODE='22023'; END IF;
END $$;

-- Classification is internal content, not client ownership or an assertion of a new original submission.
CREATE FUNCTION app_private.validate_card_copy_classification(p jsonb,p_portfolio uuid,p_initiative uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p->>'studio_id' IS NOT NULL THEN
  PERFORM 1 FROM public.studios WHERE id=(p->>'studio_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Estudio' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'studio_code_id' IS NOT NULL THEN
  PERFORM 1 FROM public.studio_codes WHERE id=(p->>'studio_code_id')::uuid AND studio_id=(p->>'studio_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Código' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'system_id' IS NOT NULL THEN
  PERFORM 1 FROM public.catalog_systems WHERE id=(p->>'system_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Producto' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'subsystem_id' IS NOT NULL THEN
  PERFORM 1 FROM public.catalog_subsystems WHERE id=(p->>'subsystem_id')::uuid AND system_id=(p->>'system_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Subproducto' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'requested_subsystem_id' IS NOT NULL THEN
  PERFORM 1 FROM public.catalog_subsystems WHERE id=(p->>'requested_subsystem_id')::uuid AND system_id=(p->>'system_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Subproducto solicitado' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'area_id' IS NOT NULL THEN
  PERFORM 1 FROM public.areas WHERE id=(p->>'area_id')::uuid AND studio_id IS NOT DISTINCT FROM (p->>'studio_id')::uuid AND parent_id IS NULL AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Área' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'subarea_id' IS NOT NULL THEN
  PERFORM 1 FROM public.areas WHERE id=(p->>'subarea_id')::uuid AND studio_id IS NOT DISTINCT FROM (p->>'studio_id')::uuid AND parent_id=(p->>'area_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Subárea' USING ERRCODE='22023'; END IF;
 END IF;
 IF p->>'request_type_id' IS NOT NULL THEN
  PERFORM 1 FROM public.request_types WHERE id=(p->>'request_type_id')::uuid AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Tipo' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_portfolio IS NOT NULL THEN
  PERFORM 1 FROM public.portfolios WHERE id=p_portfolio AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Contenedor técnico' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_initiative IS NOT NULL THEN
  PERFORM 1 FROM public.portfolio_initiatives WHERE id=p_initiative AND portfolio_id=p_portfolio AND is_active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Copy classification unavailable: Feature' USING ERRCODE='22023'; END IF;
 END IF;
END $$;
REVOKE ALL ON FUNCTION app_private.validate_card_copy_classification(jsonb,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.prepare_card_operation(p_payload jsonb,p_idempotency_key uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app_private.card_operations; a uuid[]; snap jsonb; src public.projects; req public.requests;
 files jsonb; fl jsonb; entry jsonb; idx integer; count_copies integer; result jsonb;
BEGIN
 PERFORM app_private.require_role(ARRAY['superadmin','admin']);
 PERFORM app_private.assert_payload(p_payload,ARRAY['kind','data','assignees','files','source_id']);
 IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'Idempotency key required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':card:'||p_idempotency_key::text,0));
 SELECT * INTO o FROM app_private.card_operations WHERE actor_id=auth.uid() AND intent_key=p_idempotency_key;
 IF FOUND THEN
  IF o.command IS DISTINCT FROM p_payload THEN RAISE EXCEPTION 'Idempotency key reused with different payload' USING ERRCODE='22023'; END IF;
 ELSE
  IF p_payload->>'kind'='manual' THEN
   IF jsonb_typeof(p_payload->'assignees') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Assignees required' USING ERRCODE='22023'; END IF;
   SELECT array_agg(DISTINCT value::uuid ORDER BY value::uuid) INTO a FROM jsonb_array_elements_text(p_payload->'assignees');
   PERFORM app_private.validate_card_manual(p_payload->'data',a);
   count_copies:=cardinality(a); IF count_copies IS NULL THEN RAISE EXCEPTION 'Assignees required' USING ERRCODE='22023'; END IF;
   snap:=jsonb_build_object('data',p_payload->'data','assignees',to_jsonb(a));files:=coalesce(p_payload->'files','[]');
  ELSIF p_payload->>'kind'='duplicate' THEN
   SELECT * INTO src FROM public.projects WHERE id=(p_payload->>'source_id')::uuid AND status<>'deleted' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Ticket unavailable' USING ERRCODE='42501'; END IF;
   SELECT * INTO req FROM public.requests WHERE id=src.request_id FOR SHARE;
   -- Snapshot content at prepare time. Never copy client links/access capabilities or audit/event rows.
   SELECT coalesce(jsonb_agg(to_jsonb(f)||jsonb_build_object('checklist',
    (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.order_index,c.id),'[]') FROM public.checklist_items c WHERE c.project_flow_id=f.id)) ORDER BY f.flow_type),'[]') INTO fl
     FROM public.project_flows f WHERE f.project_id=src.id;
   PERFORM app_private.validate_card_copy_classification(to_jsonb(req),src.portfolio_id,src.initiative_id);
   snap:=jsonb_build_object('project',to_jsonb(src),'request',jsonb_build_object('studio_id',req.studio_id,'studio_code_id',req.studio_code_id,'system_id',req.system_id,'subsystem_id',req.subsystem_id,'requested_subsystem_id',req.requested_subsystem_id,'area_id',req.area_id,'subarea_id',req.subarea_id,'requester_area',req.requester_area,'request_type_id',req.request_type_id,'request_type',req.request_type,'requested_priority',req.requested_priority,'needs_code',req.needs_code,'data_system_involved',req.data_system_involved,'urgent_requested',req.urgent_requested,'observations',req.observations),'flows',fl,'comments',
    (SELECT coalesce(jsonb_agg(jsonb_build_object('source_project_id',c.project_id,'source_comment_id',c.id,'source_author_id',c.user_id,'source_ticket_number',src.project_number,'source_author_name',coalesce(u.full_name,'Autor histórico no identificado'),
      'source_created_at',c.created_at,'content',c.content) ORDER BY c.created_at,c.id),'[]') FROM public.comments c LEFT JOIN public.users u ON u.id=c.user_id WHERE c.project_id=src.id),
    'inherited_comments',(SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.source_created_at,h.id),'[]') FROM public.card_comment_history h WHERE h.project_id=src.id));
   SELECT coalesce(jsonb_agg(z ORDER BY z->>'source_path'),'[]') INTO files FROM (
    SELECT jsonb_build_object('name',regexp_replace(split_part(name,'/',2),'^[0-9a-f-]{36}-',''),'size_bytes',metadata->>'size','mime_type',metadata->>'mimetype',
      'source_bucket',bucket_id,'source_path',name) z FROM storage.objects WHERE bucket_id='request-attachments' AND split_part(name,'/',1)=req.id::text
    UNION ALL SELECT jsonb_build_object('name',name,'size_bytes',size_bytes,'mime_type',mime_type,'source_bucket',bucket,'source_path',path)
      FROM public.card_attachment_copies WHERE project_id=src.id) s;
   count_copies:=1;
  ELSE RAISE EXCEPTION 'Invalid card operation' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(files)<>'array' OR jsonb_array_length(files)>4 THEN RAISE EXCEPTION 'Attachment count limit reached' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements(files) f WHERE coalesce(f->>'size_bytes','') !~ '^[0-9]{1,18}$'
   OR length(coalesce(f->>'name','')) NOT BETWEEN 1 AND 200 OR f->>'name' ~ '[/\\[:cntrl:]]'
   OR NOT coalesce(EXISTS(SELECT 1 FROM storage.buckets b WHERE b.id='card-operation-files' AND (f->>'mime_type')=ANY(b.allowed_mime_types)),false)) THEN
   RAISE EXCEPTION 'Invalid attachment metadata; historical file requires review' USING ERRCODE='22023'; END IF;
  IF (SELECT coalesce(sum((f->>'size_bytes')::bigint),0) FROM jsonb_array_elements(files) f)>2500000 THEN
   RAISE EXCEPTION 'Attachment byte limit reached' USING ERRCODE='23514'; END IF;
  INSERT INTO app_private.card_operations(actor_id,intent_key,command,snapshot) VALUES(auth.uid(),p_idempotency_key,p_payload,snap) RETURNING * INTO o;
  FOR idx IN 0..count_copies-1 LOOP
   FOR entry IN SELECT value FROM jsonb_array_elements(files) LOOP
    INSERT INTO app_private.card_operation_files(operation_id,copy_index,file_index,path,name,size_bytes,mime_type,source_bucket,source_path)
     VALUES(o.id,idx,(SELECT count(*) FROM app_private.card_operation_files WHERE operation_id=o.id AND copy_index=idx),
      o.id::text||'/'||gen_random_uuid()::text,entry->>'name',(entry->>'size_bytes')::bigint,entry->>'mime_type',
      CASE WHEN p_payload->>'kind'='duplicate' THEN entry->>'source_bucket' END,CASE WHEN p_payload->>'kind'='duplicate' THEN entry->>'source_path' END);
   END LOOP;
  END LOOP;
 END IF;
 SELECT jsonb_build_object('id',o.id,'state',o.state,'expires_at',o.expires_at,'result',o.result,
 'count',CASE WHEN o.command->>'kind'='duplicate' THEN 1 ELSE jsonb_array_length(o.snapshot->'assignees') END,
 'files',(SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.copy_index,f.file_index),'[]') FROM app_private.card_operation_files f WHERE operation_id=o.id)) INTO result;
 RETURN result;
END $$;

CREATE FUNCTION public.commit_card_operation(p_operation_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app_private.card_operations; p jsonb; src jsonb; r jsonb; f jsonb; c jsonb; rec jsonb; results jsonb:='[]';
 a uuid[]; person uuid; pid uuid; rid uuid; fid uuid; parent uuid; i integer:=0; receipt jsonb;
BEGIN
 PERFORM app_private.require_role(ARRAY['superadmin','admin']);
 SELECT * INTO o FROM app_private.card_operations WHERE id=p_operation_id AND actor_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card operation unavailable' USING ERRCODE='42501'; END IF;
 IF o.state='committed' THEN RETURN o.result; END IF;
 IF o.state<>'pending' OR o.expires_at<=clock_timestamp() THEN RAISE EXCEPTION 'Card operation expired or cancelled' USING ERRCODE='23514'; END IF;
 -- All bytes must already exist; failure here creates zero ticket/request/flow/comment rows.
 IF EXISTS(SELECT FROM app_private.card_operation_files x LEFT JOIN storage.objects s ON s.bucket_id='card-operation-files' AND s.name=x.path
  WHERE x.operation_id=o.id AND (s.id IS NULL OR coalesce(s.metadata->>'size','')<>x.size_bytes::text OR s.metadata->>'mimetype' IS DISTINCT FROM x.mime_type)) THEN
  RAISE EXCEPTION 'Evidence upload incomplete; retry before confirming' USING ERRCODE='23514'; END IF;
 IF o.command->>'kind'='manual' THEN
  p:=o.snapshot->'data';SELECT array_agg(value::uuid ORDER BY value::uuid) INTO a FROM jsonb_array_elements_text(o.snapshot->'assignees');
  PERFORM app_private.validate_card_manual(p,a);
  FOREACH person IN ARRAY a LOOP
   SELECT portfolio_id INTO parent FROM public.portfolio_initiatives WHERE id=nullif(p->>'initiative_id','')::uuid;
   rec:=public.create_internal_ticket((p-ARRAY['observations','checklist','portfolio_id'])||jsonb_build_object('assigned_dev',person,'portfolio_id',parent),md5(o.id::text||':'||person::text)::uuid);
   pid:=(rec->'project'->>'id')::uuid;rid:=(rec->>'request_id')::uuid;
   UPDATE public.requests SET observations=nullif(p->>'observations','') WHERE id=rid;
   SELECT id INTO fid FROM public.project_flows WHERE project_id=pid AND flow_type='development';
   INSERT INTO public.checklist_items(project_flow_id,phase,description,order_index)
    SELECT fid,coalesce(p->>'initial_phase','backlog'),btrim(value),ordinality-1 FROM jsonb_array_elements_text(coalesce(p->'checklist','[]')) WITH ORDINALITY;
   INSERT INTO public.card_attachment_copies(project_id,file_id,name,path,size_bytes,mime_type)
    SELECT pid,id,name,path,size_bytes,mime_type FROM app_private.card_operation_files WHERE operation_id=o.id AND copy_index=i;
   PERFORM app_private.board_event(rid,'cards_created',jsonb_build_object('operation_id',o.id,'count',cardinality(a)));
   results:=results||jsonb_build_array(jsonb_build_object('id',pid,'request_id',rid,'number',rec->>'request_number'));i:=i+1;
  END LOOP;
 ELSE
  src:=o.snapshot->'project';r:=o.snapshot->'request';
  PERFORM app_private.validate_card_copy_classification(r,(src->>'portfolio_id')::uuid,(src->>'initiative_id')::uuid);
  pid:=gen_random_uuid();rid:=gen_random_uuid();
  INSERT INTO app_private.card_copy_context VALUES(txid_current(),pid);
  -- Internal support request: a fresh INT; requester is the internal creator, never the customer's identity.
  INSERT INTO public.requests(id,number_series,requester_name,title,description,observations,origin,status,project_id,studio_id,studio_code_id,system_id,subsystem_id,requested_subsystem_id,area_id,subarea_id,requester_area,request_type_id,request_type,requested_priority,needs_code,data_system_involved,urgent_requested)
   VALUES(rid,'INT',(SELECT full_name FROM public.users WHERE id=auth.uid()),src->>'title',src->>'description',r->>'observations','Interno','approved',pid,
    (r->>'studio_id')::uuid,(r->>'studio_code_id')::uuid,(r->>'system_id')::uuid,(r->>'subsystem_id')::uuid,(r->>'requested_subsystem_id')::uuid,(r->>'area_id')::uuid,(r->>'subarea_id')::uuid,r->>'requester_area',(r->>'request_type_id')::uuid,r->>'request_type',r->>'requested_priority',(r->>'needs_code')::boolean,r->>'data_system_involved',(r->>'urgent_requested')::boolean);
  INSERT INTO public.projects(id,request_id,title,description,project_type,priority,status,is_blocked,blocked_reason,blocked_since,workflow_version,portfolio_id,initiative_id)
   VALUES(pid,rid,src->>'title',src->>'description',src->>'project_type',src->>'priority',src->>'status',(src->>'is_blocked')::boolean,src->>'blocked_reason',
    CASE WHEN (src->>'is_blocked')::boolean THEN clock_timestamp() END,(src->>'workflow_version')::integer,(src->>'portfolio_id')::uuid,(src->>'initiative_id')::uuid);
  FOR f IN SELECT value FROM jsonb_array_elements(o.snapshot->'flows') LOOP
   INSERT INTO public.project_flows(project_id,flow_type,current_phase,assigned_to,progress)
    VALUES(pid,f->>'flow_type',f->>'current_phase',NULL,coalesce((f->>'progress')::integer,0)) RETURNING id INTO fid;
   INSERT INTO public.checklist_items(project_flow_id,phase,description,completed,completed_at,order_index)
    SELECT fid,value->>'phase',value->>'description',(value->>'completed')::boolean,(value->>'completed_at')::timestamptz,(value->>'order_index')::integer
     FROM jsonb_array_elements(f->'checklist');
  END LOOP;
  INSERT INTO public.card_comment_history(project_id,source_project_id,source_comment_id,source_author_id,source_author_name,source_ticket_number,source_created_at,content)
   SELECT pid,(value->>'source_project_id')::uuid,(value->>'source_comment_id')::uuid,(value->>'source_author_id')::uuid,value->>'source_author_name',value->>'source_ticket_number',(value->>'source_created_at')::timestamptz,value->>'content'
    FROM jsonb_array_elements((o.snapshot->'comments')||(o.snapshot->'inherited_comments'));
  INSERT INTO public.card_attachment_copies(project_id,file_id,name,path,size_bytes,mime_type)
   SELECT pid,id,name,path,size_bytes,mime_type FROM app_private.card_operation_files WHERE operation_id=o.id;
  INSERT INTO public.activity_logs(project_id,user_id,action,details) VALUES(pid,auth.uid(),'card_duplicated',jsonb_build_object('source_project_id',src->>'id','operation_id',o.id));
  PERFORM app_private.board_event(rid,'card_duplicated',jsonb_build_object('source_project_id',src->>'id','operation_id',o.id,'source_created_at',src->>'created_at'));
  DELETE FROM app_private.card_copy_context WHERE transaction_id=txid_current() AND project_id=pid;
  SELECT jsonb_build_array(jsonb_build_object('id',pid,'request_id',rid,'number',project_number)) INTO results FROM public.projects WHERE id=pid;
 END IF;
 receipt:=jsonb_build_object('operation_id',o.id,'tickets',results);
 UPDATE app_private.card_operations SET state='committed',result=receipt WHERE id=o.id;
 RETURN receipt;
END $$;
CREATE FUNCTION public.cancel_card_operation(p_operation_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o app_private.card_operations;
BEGIN
 PERFORM app_private.require_role(ARRAY['superadmin','admin']);
 SELECT * INTO o FROM app_private.card_operations WHERE id=p_operation_id AND actor_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Card operation unavailable' USING ERRCODE='42501'; END IF;
 IF o.state='committed' THEN RETURN jsonb_build_object('state',o.state,'result',o.result); END IF;
 UPDATE app_private.card_operations SET state='cancelled' WHERE id=o.id;
 RETURN jsonb_build_object('state','cancelled','paths',(SELECT coalesce(jsonb_agg(path),'[]') FROM app_private.card_operation_files WHERE operation_id=o.id));
END $$;
REVOKE ALL ON FUNCTION app_private.card_copy_authorized(uuid),app_private.guard_card_operation_object(),app_private.enforce_card_operation_object(),app_private.validate_card_manual(jsonb,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.prepare_card_operation(jsonb,uuid),public.commit_card_operation(uuid),public.cancel_card_operation(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prepare_card_operation(jsonb,uuid),public.commit_card_operation(uuid),public.cancel_card_operation(uuid) TO authenticated;

-- Limpieza de staging abandonado (01/12/2026). Solo superadmin. Cancela de forma durable las operaciones pendientes
-- expiradas y devuelve las rutas aún presentes de operaciones canceladas que NO están enlazadas a ninguna copia confirmada.
-- El borrado físico se hace después con la API de Storage (política card_operation_cleanup), nunca con SQL sobre
-- storage.objects, para eliminar también el binario. Idempotente: sin rutas pendientes devuelve una lista vacía.
CREATE FUNCTION public.expire_card_operations() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expired integer;
BEGIN
 PERFORM app_private.require_role(ARRAY['superadmin']);
 UPDATE app_private.card_operations SET state='cancelled' WHERE state='pending' AND expires_at<=clock_timestamp();
 GET DIAGNOSTICS expired = ROW_COUNT;
 RETURN jsonb_build_object('expired',expired,'paths',(SELECT coalesce(jsonb_agg(f.path ORDER BY f.path),'[]')
   FROM app_private.card_operation_files f JOIN app_private.card_operations o ON o.id=f.operation_id
   WHERE o.state='cancelled' AND NOT EXISTS(SELECT 1 FROM public.card_attachment_copies a WHERE a.file_id=f.id)
     AND EXISTS(SELECT 1 FROM storage.objects s WHERE s.bucket_id='card-operation-files' AND s.name=f.path)));
END $$;
REVOKE ALL ON FUNCTION public.expire_card_operations() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.expire_card_operations() TO authenticated;
-- Existing limits must include the new independent file records before accepting an ordinary board upload.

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
    IF n+(SELECT count(*) FROM public.card_attachment_copies WHERE project_id=p_project_id)>=4
       OR reserved_bytes+legacy_bytes+p_size_bytes+(SELECT coalesce(sum(size_bytes),0) FROM public.card_attachment_copies WHERE project_id=p_project_id)>2500000 THEN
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

NOTIFY pgrst,'reload schema';
COMMIT;
