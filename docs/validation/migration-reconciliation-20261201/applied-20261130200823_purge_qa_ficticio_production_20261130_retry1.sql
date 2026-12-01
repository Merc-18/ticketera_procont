
SET CONSTRAINTS ALL DEFERRED;

CREATE TEMP TABLE _qa_purge_requests ON COMMIT DROP AS
SELECT id FROM public.requests
WHERE requester_name LIKE 'QA-FICTICIO %'
   OR description LIKE 'QA-FICTICIO %';

CREATE TEMP TABLE _qa_purge_projects ON COMMIT DROP AS
SELECT id FROM public.projects WHERE title LIKE 'QA-FICTICIO %';

CREATE TEMP TABLE _qa_purge_portfolios ON COMMIT DROP AS
SELECT id FROM public.portfolios WHERE name LIKE 'QA-FICTICIO %';

CREATE TEMP TABLE _qa_purge_initiatives ON COMMIT DROP AS
SELECT id FROM public.portfolio_initiatives WHERE name LIKE 'QA-FICTICIO %';

CREATE TEMP TABLE _qa_keep_baseline ON COMMIT DROP AS
SELECT
 (SELECT count(*) FROM public.projects p WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=p.id)) AS projects,
 (SELECT count(*) FROM public.requests r WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=r.id)) AS requests,
 (SELECT count(*) FROM public.portfolios p WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_portfolios q WHERE q.id=p.id)) AS portfolios,
 (SELECT count(*) FROM public.portfolio_initiatives i WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_initiatives q WHERE q.id=i.id)) AS initiatives,
 (SELECT count(*) FROM public.project_flows f WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=f.project_id)) AS flows,
 (SELECT count(*) FROM public.checklist_items c JOIN public.project_flows f ON f.id=c.project_flow_id WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=f.project_id)) AS checklist_items,
 (SELECT count(*) FROM public.activity_logs a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=a.project_id)) AS activity_logs,
 (SELECT count(*) FROM public.request_events e WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=e.request_id)) AS request_events,
 (SELECT count(*) FROM public.notifications n WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=n.project_id)) AS notifications,
 (SELECT count(*) FROM public.comments c WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=c.project_id)) AS comments,
 (SELECT count(*) FROM app_private.request_access a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS request_access,
 (SELECT count(*) FROM app_private.client_request_links a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS client_request_links,
 (SELECT count(*) FROM app_private.request_attachment_grants a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS request_attachment_grants,
 (SELECT count(*) FROM storage.objects) AS storage_objects,
 (SELECT count(*) FROM public.users) AS public_users,
 (SELECT count(*) FROM auth.users) AS auth_users,
 (SELECT count(*) FROM public.catalog_systems) AS catalog_systems,
 (SELECT count(*) FROM public.catalog_subsystems) AS catalog_subsystems,
 (SELECT count(*) FROM public.studios) AS studios,
 (SELECT count(*) FROM public.studio_codes) AS studio_codes,
 (SELECT count(*) FROM public.areas) AS areas,
 (SELECT count(*) FROM public.request_types) AS request_types;

DO $preflight$
DECLARE
 v_projects integer; v_requests integer; v_portfolios integer; v_initiatives integer;
 v_flows integer; v_checklist integer; v_activity integer; v_events integer;
 v_notifications integer; v_access integer;
BEGIN
 SELECT count(*) INTO v_projects FROM pg_temp._qa_purge_projects;
 SELECT count(*) INTO v_requests FROM pg_temp._qa_purge_requests;
 SELECT count(*) INTO v_portfolios FROM pg_temp._qa_purge_portfolios;
 SELECT count(*) INTO v_initiatives FROM pg_temp._qa_purge_initiatives;
 SELECT count(*) INTO v_flows FROM public.project_flows f JOIN pg_temp._qa_purge_projects q ON q.id=f.project_id;
 SELECT count(*) INTO v_checklist FROM public.checklist_items c JOIN public.project_flows f ON f.id=c.project_flow_id JOIN pg_temp._qa_purge_projects q ON q.id=f.project_id;
 SELECT count(*) INTO v_activity FROM public.activity_logs a JOIN pg_temp._qa_purge_projects q ON q.id=a.project_id;
 SELECT count(*) INTO v_events FROM public.request_events e JOIN pg_temp._qa_purge_requests q ON q.id=e.request_id;
 SELECT count(*) INTO v_notifications FROM public.notifications n JOIN pg_temp._qa_purge_projects q ON q.id=n.project_id;
 SELECT count(*) INTO v_access FROM app_private.request_access a JOIN pg_temp._qa_purge_requests q ON q.id=a.request_id;

 IF ROW(v_projects,v_requests,v_portfolios,v_initiatives,v_flows,v_checklist,v_activity,v_events,v_notifications,v_access)
    IS DISTINCT FROM ROW(48,56,3,8,48,219,35,732,20,43) THEN
   RAISE EXCEPTION 'QA purge preflight count mismatch. Found projects %, requests %, portfolios %, initiatives %, flows %, checklist %, activity logs %, request events %, notifications %, request access %.',
     v_projects,v_requests,v_portfolios,v_initiatives,v_flows,v_checklist,v_activity,v_events,v_notifications,v_access;
 END IF;

 IF EXISTS (
   SELECT 1 FROM public.projects p JOIN pg_temp._qa_purge_projects q ON q.id=p.id
   LEFT JOIN public.requests r ON r.id=p.request_id
   WHERE r.id IS NULL OR NOT (r.requester_name LIKE 'QA-FICTICIO %' OR r.description LIKE 'QA-FICTICIO %')
 ) THEN RAISE EXCEPTION 'A QA project is not linked to a QA request.'; END IF;

 IF EXISTS (
   SELECT 1 FROM public.requests r JOIN pg_temp._qa_purge_requests q ON q.id=r.id
   JOIN public.projects p ON p.id=r.project_id
   WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects qp WHERE qp.id=p.id)
 ) THEN RAISE EXCEPTION 'A QA request points to a non-QA project.'; END IF;

 IF EXISTS (
   SELECT 1 FROM public.projects p JOIN public.portfolio_initiatives i ON i.id=p.initiative_id
   JOIN pg_temp._qa_purge_initiatives qi ON qi.id=i.id
   WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects qp WHERE qp.id=p.id)
 ) THEN RAISE EXCEPTION 'A non-QA project references a QA initiative.'; END IF;

 IF EXISTS (
   SELECT 1 FROM public.projects p JOIN public.portfolios po ON po.id=p.portfolio_id
   JOIN pg_temp._qa_purge_portfolios qp ON qp.id=po.id
   WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects qj WHERE qj.id=p.id)
 ) THEN RAISE EXCEPTION 'A non-QA project references a QA portfolio.'; END IF;

 IF EXISTS (
   SELECT 1 FROM public.portfolio_initiatives i JOIN pg_temp._qa_purge_portfolios qp ON qp.id=i.portfolio_id
   WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_initiatives qi WHERE qi.id=i.id)
 ) THEN RAISE EXCEPTION 'A non-QA initiative references a QA portfolio.'; END IF;

 IF EXISTS (
   SELECT 1 FROM storage.objects o
   WHERE split_part(o.name,'/',1) IN (SELECT id::text FROM pg_temp._qa_purge_requests)
 ) THEN RAISE EXCEPTION 'QA requests still have Storage objects; use the Storage API before purging.'; END IF;

 IF EXISTS (
   SELECT 1 FROM auth.users
   WHERE lower(coalesce(email,'')) LIKE '%qa-ficticio%'
      OR lower(coalesce(email,'')) LIKE '%example.invalid%'
 ) THEN RAISE EXCEPTION 'QA-like Auth users exist and require separate review.'; END IF;
END
$preflight$;

-- Temporary, transaction-scoped exception: only QA-owned history may be deleted.
CREATE OR REPLACE FUNCTION app_private.immutable_board_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE old_row jsonb;
BEGIN
  IF TG_OP='DELETE' THEN
    old_row := to_jsonb(OLD);
    IF TG_TABLE_NAME='activity_logs'
       AND EXISTS (
         SELECT 1 FROM public.projects p
         WHERE p.id=(old_row->>'project_id')::uuid AND p.title LIKE 'QA-FICTICIO %'
       ) THEN RETURN OLD; END IF;
    IF TG_TABLE_NAME='request_events'
       AND EXISTS (
         SELECT 1 FROM public.requests r
         WHERE r.id=(old_row->>'request_id')::uuid
           AND (r.requester_name LIKE 'QA-FICTICIO %' OR r.description LIKE 'QA-FICTICIO %')
       ) THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION 'Operational history is immutable' USING ERRCODE='23514';
END
$function$;

CREATE OR REPLACE FUNCTION app_private.board_project_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.title LIKE 'QA-FICTICIO %' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Projects and operational history cannot be purged' USING ERRCODE='23514';
  END IF;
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
END
$function$;

CREATE OR REPLACE FUNCTION app_private.board_flow_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE p public.projects;
BEGIN
  IF TG_OP='DELETE' THEN
    SELECT * INTO p FROM public.projects WHERE id=OLD.project_id;
    IF NOT FOUND OR p.title LIKE 'QA-FICTICIO %' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Existing flows and checklists cannot be removed' USING ERRCODE='23514';
  END IF;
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
END
$function$;

DELETE FROM public.checklist_items c
USING public.project_flows f, pg_temp._qa_purge_projects q
WHERE c.project_flow_id=f.id AND f.project_id=q.id;

DELETE FROM app_private.client_request_links l
USING pg_temp._qa_purge_requests q
WHERE l.request_id=q.id;

DELETE FROM app_private.request_attachment_grants g
USING pg_temp._qa_purge_requests q
WHERE g.request_id=q.id;

DELETE FROM public.request_events e
USING pg_temp._qa_purge_requests q
WHERE e.request_id=q.id;

DELETE FROM public.activity_logs a
USING pg_temp._qa_purge_projects q
WHERE a.project_id=q.id;

DELETE FROM public.requests r
USING pg_temp._qa_purge_requests q
WHERE r.id=q.id;

DELETE FROM public.projects p
USING pg_temp._qa_purge_projects q
WHERE p.id=q.id;

DELETE FROM public.portfolio_initiatives i
USING pg_temp._qa_purge_initiatives q
WHERE i.id=q.id;

DELETE FROM public.portfolios p
USING pg_temp._qa_purge_portfolios q
WHERE p.id=q.id;

-- Restore original guards before the migration completes.
CREATE OR REPLACE FUNCTION app_private.immutable_board_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN RAISE EXCEPTION 'Operational history is immutable' USING ERRCODE='23514'; END
$function$;

CREATE OR REPLACE FUNCTION app_private.board_project_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
END
$function$;

CREATE OR REPLACE FUNCTION app_private.board_flow_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
END
$function$;

CREATE TEMP TABLE _qa_keep_after ON COMMIT DROP AS
SELECT
 (SELECT count(*) FROM public.projects p WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=p.id)) AS projects,
 (SELECT count(*) FROM public.requests r WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=r.id)) AS requests,
 (SELECT count(*) FROM public.portfolios p WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_portfolios q WHERE q.id=p.id)) AS portfolios,
 (SELECT count(*) FROM public.portfolio_initiatives i WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_initiatives q WHERE q.id=i.id)) AS initiatives,
 (SELECT count(*) FROM public.project_flows f WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=f.project_id)) AS flows,
 (SELECT count(*) FROM public.checklist_items c JOIN public.project_flows f ON f.id=c.project_flow_id WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=f.project_id)) AS checklist_items,
 (SELECT count(*) FROM public.activity_logs a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=a.project_id)) AS activity_logs,
 (SELECT count(*) FROM public.request_events e WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=e.request_id)) AS request_events,
 (SELECT count(*) FROM public.notifications n WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=n.project_id)) AS notifications,
 (SELECT count(*) FROM public.comments c WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_projects q WHERE q.id=c.project_id)) AS comments,
 (SELECT count(*) FROM app_private.request_access a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS request_access,
 (SELECT count(*) FROM app_private.client_request_links a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS client_request_links,
 (SELECT count(*) FROM app_private.request_attachment_grants a WHERE NOT EXISTS (SELECT 1 FROM pg_temp._qa_purge_requests q WHERE q.id=a.request_id)) AS request_attachment_grants,
 (SELECT count(*) FROM storage.objects) AS storage_objects,
 (SELECT count(*) FROM public.users) AS public_users,
 (SELECT count(*) FROM auth.users) AS auth_users,
 (SELECT count(*) FROM public.catalog_systems) AS catalog_systems,
 (SELECT count(*) FROM public.catalog_subsystems) AS catalog_subsystems,
 (SELECT count(*) FROM public.studios) AS studios,
 (SELECT count(*) FROM public.studio_codes) AS studio_codes,
 (SELECT count(*) FROM public.areas) AS areas,
 (SELECT count(*) FROM public.request_types) AS request_types;

DO $verify$
BEGIN
 IF EXISTS (SELECT 1 FROM public.projects WHERE title LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.requests WHERE requester_name LIKE 'QA-FICTICIO %' OR description LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.portfolios WHERE name LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.portfolio_initiatives WHERE name LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.project_flows f JOIN public.projects p ON p.id=f.project_id WHERE p.title LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.checklist_items c JOIN public.project_flows f ON f.id=c.project_flow_id JOIN public.projects p ON p.id=f.project_id WHERE p.title LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.activity_logs a JOIN public.projects p ON p.id=a.project_id WHERE p.title LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.request_events e JOIN public.requests r ON r.id=e.request_id WHERE r.requester_name LIKE 'QA-FICTICIO %' OR r.description LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM public.notifications n JOIN public.projects p ON p.id=n.project_id WHERE p.title LIKE 'QA-FICTICIO %')
    OR EXISTS (SELECT 1 FROM app_private.request_access a JOIN public.requests r ON r.id=a.request_id WHERE r.requester_name LIKE 'QA-FICTICIO %' OR r.description LIKE 'QA-FICTICIO %')
 THEN RAISE EXCEPTION 'QA purge verification failed: QA-FICTICIO rows remain.'; END IF;

 IF EXISTS (SELECT 1 FROM pg_temp._qa_keep_baseline b CROSS JOIN pg_temp._qa_keep_after a WHERE to_jsonb(b) IS DISTINCT FROM to_jsonb(a)) THEN
   RAISE EXCEPTION 'QA purge verification failed: at least one protected non-QA count changed.';
 END IF;

 IF (SELECT count(*) FROM storage.objects) <> 3 THEN
   RAISE EXCEPTION 'QA purge verification failed: the three existing Storage objects were not preserved.';
 END IF;

 IF NOT EXISTS (SELECT 1 FROM public.portfolios WHERE name='Gestión' AND is_active) THEN
   RAISE EXCEPTION 'QA purge verification failed: the real Gestión container is missing.';
 END IF;
END
$verify$;
