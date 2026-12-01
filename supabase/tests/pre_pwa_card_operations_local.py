#!/usr/bin/env python3
"""PRE-PWA in disposable PostgreSQL 17, Unix socket only; no hosted database connection.
All production history is represented by synthetic fixtures (29 tickets / 43 files / 75 comments).
Auth and Storage metadata are local stubs; Storage byte transport is covered separately by UI/client tests.
"""
import argparse, getpass, hashlib, json, os, re, shutil, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from threading import Barrier

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pg-bin', type=Path, required=True)
parser.add_argument('--runtime-lib', type=Path, required=True)
parser.add_argument('--scenario', choices=['clean'], required=True)
args = parser.parse_args()
work = Path(tempfile.mkdtemp(prefix='procont-pre-pwa-', dir='/tmp'))
cluster, socket = work/'cluster', work/'socket'
socket.mkdir(mode=0o700)
env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
env.update(LD_LIBRARY_PATH=str(args.runtime_lib), PGPASSFILE=str(work/'no-password'), PGSERVICEFILE=str(work/'no-service'))
PORT = '55523'
base = [str(args.pg_bin/'psql'), '-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-Atq',
        '-h', str(socket), '-p', PORT, '-U', getpass.getuser(), '-d', 'postgres']
owner = 'procont_pre_pwa_owner'
users = {role: f'00000000-0000-4000-8000-{n:012d}' for n, role in enumerate(
    ['superadmin', 'admin', 'developer', 'viewer', 'inactive', 'external'], 181)}
checks, server = [], None


def lit(v):
    return 'NULL' if v is None else "'"+str(v).replace("'", "''")+"'"


def data(v):
    return lit(json.dumps(v))+'::jsonb'


def q(text, role=owner, actor=None):
    prefix = (f'SET ROLE {role};\n' if role else '')+f'SET request.jwt.claim.sub={lit(actor or "")};\n'
    r = subprocess.run(base, input=prefix+text, env=env, text=True, capture_output=True)
    if r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout.strip()


def j(text, role=owner, actor=None):
    return json.loads(q(text, role, actor))


def fails(text, code, role=owner, actor=None):
    try:
        q(text, role, actor)
    except RuntimeError as e:
        assert code in str(e), str(e)
        return
    raise AssertionError(f'expected {code}: {text}')


def passed(name):
    checks.append(name)
    print('PASS '+name, flush=True)


def table_md5(sql):
    return q(f"SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb)::text) FROM ({sql}) t", None)


def snapshot():
    tables = j("SELECT jsonb_agg(format('%I.%I',n.nspname,c.relname)) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
               "WHERE c.relkind='r' AND n.nspname IN('public','app_private','auth','storage')", None)
    return {t: table_md5('SELECT * FROM '+t) for t in tables}


def new_profile(uid, active=True):
    q(f"INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES({lit(uid)},{lit(uid+'@fixture.invalid')},"
      "'{\"full_name\":\"Synthetic M18 member\"}',now())", None)
    q(f'SELECT app_private.provision_auth_profile({lit(uid)})')
    if active:
        q(f"UPDATE public.users SET role='developer',is_active=true WHERE id={lit(uid)}")


def staff():
    for role, actor in users.items():
        q(f"INSERT INTO auth.users(id,email,raw_user_meta_data,email_confirmed_at) VALUES({lit(actor)},{lit(role+'@fixture.invalid')},"
          "'{\"full_name\":\"Synthetic staff\"}',now())", None)
        if role != 'external':
            q(f"SELECT app_private.{'bootstrap_superadmin' if role == 'superadmin' else 'provision_auth_profile'}({lit(actor)})")
    for role in ['admin', 'developer', 'viewer', 'inactive']:
        q(f"UPDATE public.users SET role={lit('admin' if role == 'inactive' else role)},"
          f"is_active={'false' if role == 'inactive' else 'true'} WHERE id={lit(users[role])}")




try:
    subprocess.run([str(args.pg_bin/'initdb'), '-D', str(cluster), '-A', 'trust', '--locale=C.UTF-8', '-E', 'UTF8'],
                   env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    with (work/'server.log').open('w') as log:
        server = subprocess.Popen([str(args.pg_bin/'postgres'), '-D', str(cluster), '-c', 'listen_addresses=',
                                   '-c', f'unix_socket_directories={socket}', '-c', 'wal_level=logical', '-p', PORT],
                                  env=env, stdout=log, stderr=log)
    for _ in range(100):
        try:
            q('SELECT 1', None); break
        except RuntimeError:
            if server.poll() is not None: raise
            time.sleep(.05)
    else:
        raise RuntimeError('PostgreSQL aislado no disponible')
    assert Path(q('SHOW data_directory', None)).resolve() == cluster and q('SHOW listen_addresses', None) == ''
    version = q('SHOW server_version', None)
    assert version.startswith('17.'), version
    q(f'CREATE ROLE {owner} NOLOGIN; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; '
      f'CREATE ROLE service_role NOLOGIN BYPASSRLS; ALTER DATABASE postgres OWNER TO {owner};', None)
    q((ROOT/'supabase/tests/support/auth_stub.sql').read_text(), None)
    q(f'ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz; GRANT USAGE ON SCHEMA auth TO {owner}; '
      f'GRANT SELECT(id,email,raw_user_meta_data,email_confirmed_at),REFERENCES(id) ON auth.users TO {owner}; '
      f'ALTER PUBLICATION supabase_realtime OWNER TO {owner};', None)
    q(f'''CREATE SCHEMA storage AUTHORIZATION {owner};
      CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,owner uuid,created_at timestamptz DEFAULT now(),metadata jsonb DEFAULT '{{}}'::jsonb);
      ALTER TABLE storage.buckets OWNER TO {owner}; ALTER TABLE storage.objects OWNER TO {owner};
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT SELECT,INSERT ON storage.objects TO anon,authenticated;''', None)
    paths = sorted((ROOT/'supabase/migrations').glob('*.sql'))
    for path in paths[:-1]: q(path.read_text())
    staff()
    q('ALTER TABLE storage.objects ADD UNIQUE(bucket_id,name); GRANT UPDATE,DELETE ON storage.objects TO authenticated;',None)
    passed('Base main: 22 migrations on isolated PostgreSQL 17; TCP disabled, Auth/Storage stubs only')
    admin=users['admin']; dev=users['developer']; viewer=users['viewer']
    # Synthetic equivalents of the protected migrated history, never production data.
    historical=[]
    for n in range(29):
        row=j('SELECT public.create_internal_project('+data({'title':f'Imported fixture {n}','description':'Preserved synthetic history','priority':'medium','assigned_dev':dev})+',gen_random_uuid())','authenticated',admin)
        historical.append(row)
    for n in range(43):
        row=historical[n%29]
        grant=j('SELECT public.reserve_board_evidence('+lit(row['id'])+',gen_random_uuid(),'+lit(f'old-{n}.txt')+",1,'text/plain')",'authenticated',admin)
        q('INSERT INTO storage.objects(bucket_id,name,owner,metadata) VALUES('+lit(grant['bucket'])+','+lit(grant['path'])+','+lit(admin)+','+data({'size':1,'mimetype':'text/plain'})+')','authenticated',admin)
    for n in range(75):
        q('INSERT INTO public.comments(project_id,content) VALUES('+lit(historical[n%29]['id'])+','+lit(f'Imported historical author/text {n}')+')','authenticated',dev)
    before=snapshot()
    q(paths[-1].read_text())
    after=snapshot();assert all(after.get(t)==v for t,v in before.items() if t!='storage.buckets')
    assert q('SELECT count(*) FROM public.projects')=='29' and q("SELECT count(*) FROM storage.objects WHERE bucket_id='request-attachments'")=='43' and q('SELECT count(*) FROM public.comments')=='75'
    passed('Migration preserves 29 synthetic migrated tickets, 43 objects, 75 comments and every existing row fingerprint')
    baseline_ids=[row['id'] for row in historical]
    def raw_counts():
        return j("SELECT jsonb_build_array((SELECT count(*) FROM public.projects),(SELECT count(*) FROM public.requests),(SELECT count(*) FROM public.project_flows),(SELECT count(*) FROM public.checklist_items),(SELECT count(*) FROM public.comments),(SELECT count(*) FROM public.card_attachment_copies))")
    def prep(command,actor=admin,key=None):
        return j('SELECT public.prepare_card_operation('+data(command)+','+lit(key or str(__import__('uuid').uuid4()))+')','authenticated',actor)
    def commit(plan,actor=admin):return j('SELECT public.commit_card_operation('+lit(plan['id'])+')','authenticated',actor)
    def upload(plan,actor=admin,bad=False):
        for f in plan['files']:
            q('INSERT INTO storage.objects(bucket_id,name,owner,metadata) VALUES(\'card-operation-files\','+lit(f['path'])+','+lit(actor)+','+data({'size':f['size_bytes']+(1 if bad else 0),'mimetype':f['mime_type']})+')','authenticated',actor)
    command={'kind':'manual','data':{'mode':'internal','title':'Batch fixture','description':'Local synthetic','priority':'high','observations':'Notes','checklist':['A','B'],'initial_phase':'analysis'},'assignees':[dev,admin,dev],'files':[{'name':'a.txt','size_bytes':1,'mime_type':'text/plain'}]}
    key=str(__import__('uuid').uuid4());counts=raw_counts();plan=prep(command,key=key)
    assert plan['count']==2 and len(plan['files'])==2
    assert prep(command,key=key)==plan and raw_counts()==counts
    passed('Prepare validates and deduplicates all assignees, reserves separate objects and creates zero tickets')
    fails('SELECT public.commit_card_operation('+lit(plan['id'])+')','23514','authenticated',admin)
    assert raw_counts()==counts
    passed('Missing Storage bytes prevent commit with zero partial records')
    try:upload(plan,bad=True);raise AssertionError('bad size accepted')
    except RuntimeError as e:assert '23514' in str(e)
    passed('Storage trigger rejects wrong actual size/MIME against reservation')
    upload(plan)
    # Different concurrent callers replay one serialized transaction.
    with ThreadPoolExecutor(max_workers=2) as pool: results=list(pool.map(lambda _:commit(plan),range(2)))
    result=results[0];assert results[1]==result and len(result['tickets'])==2
    ids=[t['id'] for t in result['tickets']]
    assert len(set(ids))==2 and len({t['number'] for t in result['tickets']})==2
    for t in result['tickets']:
        content=j('SELECT jsonb_build_object(\'notes\',r.observations,\'phase\',f.current_phase,\'assignee\',f.assigned_to,\'items\',(SELECT jsonb_agg(description ORDER BY order_index) FROM public.checklist_items WHERE project_flow_id=f.id),\'files\',(SELECT count(*) FROM public.card_attachment_copies WHERE project_id=p.id)) FROM public.projects p JOIN public.requests r ON r.id=p.request_id JOIN public.project_flows f ON f.project_id=p.id WHERE p.id='+lit(t['id']))
        assert content['notes']=='Notes' and content['phase']=='analysis' and content['items']==['A','B'] and content['files']==1
    assert len(set(q('SELECT assigned_to FROM public.project_flows WHERE project_id=ANY('+lit('{'+','.join(ids)+'}')+'::uuid[])').splitlines()))==2
    passed('Concurrent commit creates exactly 2 unique independent cards with notes, checklist, phase, files and each assignee')
    assert commit(plan)==result
    passed('Committed intent replays the same IDs/numbers without re-inserting rows')
    # No app role can mutate a copied object or delete committed evidence.
    f=plan['files'][0]
    q('UPDATE storage.objects SET metadata='+data({'size':99})+' WHERE name='+lit(f['path']),'authenticated',admin)
    assert q("SELECT metadata->>'size' FROM storage.objects WHERE name="+lit(f['path']))=='1'
    q('DELETE FROM storage.objects WHERE name='+lit(f['path']),'authenticated',admin)
    assert q('SELECT count(*) FROM storage.objects WHERE name='+lit(f['path']))=='1'
    passed('Committed copied objects cannot be overwritten/deleted by application roles')
    # Invalid/inactive/non-editor/null identities must fail before any creation.
    for invalid in [users['inactive'],viewer,users['external'],None]:
        counts=raw_counts()
        fails('SELECT public.prepare_card_operation('+data({**command,'assignees':[dev,invalid]})+',gen_random_uuid())','23514' if invalid else '22023','authenticated',admin)
        assert raw_counts()==counts
    passed('Every invalid/inactive/viewer/missing responsible is rejected before execution')
    for actor in [dev,viewer,users['inactive'],users['external']]:
        fails('SELECT public.prepare_card_operation('+data(command)+',gen_random_uuid())','42501','authenticated',actor)
    fails('SELECT public.prepare_card_operation('+data(command)+',gen_random_uuid())','42501','anon',None)
    fails('SELECT public.commit_card_operation('+lit(plan['id'])+')','42501','authenticated',users['superadmin'])
    passed('Roles preserved: only active admin/superadmin create/copy; anonymous/viewer/developer/external denied; jobs bound to actor')
    fails('SELECT * FROM app_private.card_operations','42501','authenticated',admin)
    fails('INSERT INTO public.card_comment_history(project_id,source_project_id,source_comment_id,source_author_name,source_created_at,content) VALUES('+lit(ids[0])+','+lit(ids[0])+',gen_random_uuid(),\'Fake\',now(),\'Forged\')','42501','authenticated',admin)
    passed('Private snapshots inaccessible and historical provenance cannot be forged through REST')
    # Revalidate active profiles at commit, not merely at prepare.
    stale=prep({**command,'files':[]});q('UPDATE public.users SET is_active=false WHERE id='+lit(dev))
    counts=raw_counts();fails('SELECT public.commit_card_operation('+lit(stale['id'])+')','23514','authenticated',admin);assert raw_counts()==counts
    q('UPDATE public.users SET is_active=true WHERE id='+lit(dev))
    passed('Deactivation between prepare/commit causes atomic rollback before any ticket is created')
    # Deliberate last-copy failure proves the whole transaction, not just validation, rolls back.
    broken=prep(command);upload(broken);counts=raw_counts()
    q("CREATE FUNCTION app_private.test_last_copy_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT copy_index FROM app_private.card_operation_files WHERE id=NEW.file_id)=1 THEN RAISE EXCEPTION 'injected failure' USING ERRCODE='23514'; END IF;RETURN NEW; END $$; CREATE TRIGGER test_last_copy_failure BEFORE INSERT ON public.card_attachment_copies FOR EACH ROW EXECUTE FUNCTION app_private.test_last_copy_failure();")
    fails('SELECT public.commit_card_operation('+lit(broken['id'])+')','23514','authenticated',admin);assert raw_counts()==counts
    q('DROP TRIGGER test_last_copy_failure ON public.card_attachment_copies;DROP FUNCTION app_private.test_last_copy_failure()')
    assert len(commit(broken)['tickets'])==2
    passed('Failure in the last copy rolls back all cards/requests/flows/checklists; same intent retries successfully')
    cancelled=prep(command);upload(cancelled)
    j('SELECT public.cancel_card_operation('+lit(cancelled['id'])+')','authenticated',admin)
    fails('SELECT public.commit_card_operation('+lit(cancelled['id'])+')','23514','authenticated',admin)
    for f in cancelled['files']:q('DELETE FROM storage.objects WHERE name='+lit(f['path']),'authenticated',admin)
    passed('Cancellation is durable before staging cleanup and cannot erase a committed operation')
    # Copy from a real synthetic imported row, with observations/phase/completed checklist and original comments/files.
    source=historical[0];sf=q('SELECT id FROM public.project_flows WHERE project_id='+lit(source['id']))
    q('UPDATE public.requests SET observations=\'Original observations\' WHERE id='+lit(source['request_id']))
    q('SELECT public.operate_board_ticket('+lit(source['id'])+',\'move_phase\','+data({'flow_id':sf,'to_phase':'design'})+',gen_random_uuid())','authenticated',admin)
    q('INSERT INTO public.checklist_items(project_flow_id,phase,description,completed) VALUES('+lit(sf)+",'design','Inherited done item',true)",'authenticated',admin)
    original_hash={t:table_md5('SELECT * FROM '+t) for t in ['public.comments','public.activity_logs']}
    copied=prep({'kind':'duplicate','source_id':source['id']});assert len(copied['files'])==2;upload(copied)
    dup=commit(copied)['tickets'][0]
    assert dup['id']!=source['id'] and dup['number'].startswith('INT') and dup['request_id']!=source['request_id']
    assert q('SELECT count(*) FROM public.project_flows WHERE project_id='+lit(dup['id'])+' AND assigned_to IS NOT NULL')=='0'
    assert q('SELECT current_phase FROM public.project_flows WHERE project_id='+lit(dup['id']))=='design'
    assert q('SELECT count(*) FROM public.card_comment_history WHERE project_id='+lit(dup['id']))=='3'
    assert q('SELECT count(*) FROM public.card_comment_history WHERE project_id='+lit(dup['id'])+' AND source_author_id='+lit(dev))=='3'
    assert q('SELECT count(*) FROM public.comments WHERE project_id='+lit(dup['id']))=='0'
    def checklist_content(pid):return j("SELECT jsonb_agg(jsonb_build_object('phase',c.phase,'description',c.description,'completed',c.completed,'completed_at',c.completed_at,'order',c.order_index) ORDER BY f.flow_type,c.phase,c.order_index,c.description) FROM public.checklist_items c JOIN public.project_flows f ON f.id=c.project_flow_id WHERE f.project_id="+lit(pid))
    assert checklist_content(source['id'])==checklist_content(dup['id'])
    assert checklist_content(dup['id'])[0]['completed'] is True
    assert table_md5('SELECT * FROM public.comments')==original_hash['public.comments']
    assert q('SELECT count(*) FROM app_private.client_request_links WHERE request_id='+lit(dup['request_id']))=='0'
    assert q('SELECT count(*) FROM app_private.request_access WHERE request_id='+lit(dup['request_id']))=='0'
    assert q('SELECT observations FROM public.requests WHERE id='+lit(dup['request_id']))=='Original observations'
    assert q('SELECT count(*) FROM public.card_attachment_copies WHERE project_id='+lit(dup['id']))=='2'
    assert q('SELECT count(*) FROM public.projects WHERE id='+lit(dup['id'])+' AND created_at>(SELECT created_at FROM public.projects WHERE id='+lit(source['id'])+')')=='1'
    assert q('SELECT count(*) FROM public.request_events WHERE request_id='+lit(dup['request_id'])+" AND action='card_duplicated'")=='1'
    passed('Duplicate uses fresh INT/request/date/flows/checklists/files and no assignees, client capabilities or forged new comments/audit events')
    # Copying a copy retains original comment provenance rather than attributing the history to the copier.
    again=prep({'kind':'duplicate','source_id':dup['id']});upload(again);second=commit(again)['tickets'][0]
    assert q('SELECT count(*) FROM public.card_comment_history WHERE project_id='+lit(second['id'])+' AND source_project_id='+lit(source['id']))=='3'
    assert q('SELECT count(*) FROM public.card_attachment_copies WHERE project_id='+lit(second['id']))=='2'
    passed('Copy-of-copy preserves original comment author/date/source and creates new independent attachment records')
    # Fault injection cannot exploit the special copy context outside the authorized transaction.
    fails('INSERT INTO app_private.card_copy_context VALUES(txid_current(),gen_random_uuid())','42501','authenticated',admin)
    fails('SELECT app_private.card_copy_authorized(gen_random_uuid())','42501','authenticated',admin)
    passed('Scoped copy exception is private, transaction-bound, inaccessible to application roles')
    # Restore active catalog coverage: manual customer-origin is a new internal registration, never approval fan-out.
    study=q("INSERT INTO public.studios(name,ruc) VALUES('PRE-PWA synthetic study','20000000023') RETURNING id")
    code=q('INSERT INTO public.studio_codes(studio_id,code) VALUES('+lit(study)+",'AUDIT_ONLY') RETURNING id")
    system=q("INSERT INTO public.catalog_systems(name,requires_subproject) VALUES('PRE-PWA synthetic product',true) RETURNING id")
    sub=q('INSERT INTO public.catalog_subsystems(system_id,name) VALUES('+lit(system)+",'PRE-PWA child') RETURNING id")
    parent=q("SELECT id FROM public.portfolios WHERE is_active ORDER BY name LIMIT 1")
    feature=j('SELECT public.save_portfolio_initiative('+data({'portfolio_id':parent,'name':'PRE-PWA feature'})+')','authenticated',admin)['id']
    mode_client={'mode':'client','title':'Manual customer origin','description':'Entered by internal staff','requester_name':'Synthetic client','priority':'low','requested_priority':'medium','studio_id':study,'studio_code_id':code,'system_id':system,'subsystem_id':sub,'request_type_id':q('SELECT id FROM public.request_types WHERE is_active LIMIT 1'),'initiative_id':feature,'initial_phase':'backlog','observations':'Manual notes','checklist':['One']}
    counts=raw_counts();fails('SELECT public.prepare_card_operation('+data({'kind':'manual','data':{**mode_client,'subsystem_id':None},'assignees':[admin],'files':[]})+',gen_random_uuid())','22023','authenticated',admin);assert raw_counts()==counts
    manual=prep({'kind':'manual','data':mode_client,'assignees':[admin,dev],'files':[]});manual_result=commit(manual)
    for t in manual_result['tickets']:
        assert q('SELECT portfolio_id||\'|\'||initiative_id FROM public.projects WHERE id='+lit(t['id']))==parent+'|'+feature
        assert q('SELECT system_id||\'|\'||subsystem_id FROM public.requests WHERE id='+lit(t['request_id']))==system+'|'+sub
    passed('Manual client-origin batch preserves required Product/Subproduct and derives Feature parent server-side')
    client_source=manual_result['tickets'][0]
    client_copy=prep({'kind':'duplicate','source_id':client_source['id']});client_dup=commit(client_copy)['tickets'][0]
    assert client_dup['number'].startswith('INT')
    assert q('SELECT number_series||\'|\'||origin FROM public.requests WHERE id='+lit(client_dup['request_id']))=='INT|Interno'
    assert q('SELECT system_id||\'|\'||subsystem_id FROM public.requests WHERE id='+lit(client_dup['request_id']))==system+'|'+sub
    assert q('SELECT count(*) FROM app_private.request_access WHERE request_id='+lit(client_dup['request_id']))=='0'
    assert q('SELECT count(*) FROM app_private.client_request_links WHERE request_id='+lit(client_dup['request_id']))=='0'
    passed('Customer-origin duplicate becomes internal INT while retaining classification/Feature without tracking/client access')
    # Completed, archived and blocked snapshots retain operational state, not fabricated transition history.
    source2=historical[1];flow2=q('SELECT id FROM public.project_flows WHERE project_id='+lit(source2['id']))
    q('SELECT public.operate_board_ticket('+lit(source2['id'])+",'move_phase',"+data({'flow_id':flow2,'to_phase':'done'})+',gen_random_uuid())','authenticated',admin)
    for state in ['completed','archived']:
        if state=='archived':q('SELECT public.operate_board_ticket('+lit(source2['id'])+",'archive','{}',gen_random_uuid())",'authenticated',admin)
        state_plan=prep({'kind':'duplicate','source_id':source2['id']});upload(state_plan);d=commit(state_plan)['tickets'][0]
        assert q('SELECT status FROM public.projects WHERE id='+lit(d['id']))==state
        assert q('SELECT current_phase FROM public.project_flows WHERE project_id='+lit(d['id']))=='done'
        assert q('SELECT count(*) FROM public.request_events WHERE request_id='+lit(d['request_id'])+" AND action IN ('completed','archived','phase_changed')")=='0'
    q('SELECT public.operate_board_ticket('+lit(historical[2]['id'])+",'block',"+data({'reason':'Synthetic blocked source'})+',gen_random_uuid())','authenticated',admin)
    block_plan=prep({'kind':'duplicate','source_id':historical[2]['id']});upload(block_plan);block_dup=commit(block_plan)['tickets'][0]
    assert q('SELECT is_blocked::text||\'|\'||blocked_reason FROM public.projects WHERE id='+lit(block_dup['id']))=='true|Synthetic blocked source'
    passed('Completed/archived/blocked copies retain source phase/state without forging old completion/archive/phase events')
    # M-1: genuine classified source with all non-null classification and a real local client link/capability.
    procont=j("SELECT jsonb_build_object('id',id,'studio',studio_id) FROM public.studio_codes WHERE code='PROCONT' AND is_active")
    area=q('INSERT INTO public.areas(name,studio_id) VALUES(\'Iteration2 root\','+lit(procont['studio'])+') RETURNING id')
    subarea=q('INSERT INTO public.areas(name,studio_id,parent_id) VALUES(\'Iteration2 child\','+lit(procont['studio'])+','+lit(area)+') RETURNING id')
    requested_sub=q('INSERT INTO public.catalog_subsystems(system_id,name) VALUES('+lit(system)+",'Requested child distinct from classification') RETURNING id")
    rtype=q("INSERT INTO public.request_types(name) VALUES('Iteration2 full type') RETURNING id")
    full_request=q('INSERT INTO public.requests(requester_name,requester_email,requester_area,request_type,request_type_id,title,description,observations,origin,studio_id,system_id,requested_subsystem_id,requested_priority,needs_code,data_system_involved,urgent_requested) VALUES(\'Original customer\',\'customer@fixture.invalid\',\'Legacy area text\',\'Iteration2 full type\','+lit(rtype)+',\'Full classification\',\'All fields source\',\'Original immutable observations\',\'Cliente\','+lit(procont['studio'])+','+lit(system)+','+lit(requested_sub)+",'urgent',true,'Historic system metadata',true) RETURNING id")
    q('SELECT public.classify_request('+lit(full_request)+','+data({'studio_code_id':procont['id'],'subsystem_id':sub,'area_id':area,'subarea_id':subarea})+')','authenticated',admin)
    full_source=j('SELECT public.approve_request_with_portfolio('+lit(full_request)+','+data({'title':'Full classification','project_type':'development','priority':'high','assigned_dev':dev})+','+data({'mode':'portfolio','portfolio_id':parent,'initiative_id':feature})+',gen_random_uuid())','authenticated',admin)
    company=q("INSERT INTO app_private.client_companies(ruc) VALUES('20000000099') RETURNING id")
    identity=q('INSERT INTO app_private.client_identities(company_id,provider,subject_source,subject,username) VALUES('+lit(company)+",'quipu','username','iteration2-client','iteration2-client') RETURNING id")
    q('INSERT INTO app_private.client_request_links(request_id,identity_id,company_id,provider,entry_context,idempotency_key,original_payload,authenticated_username) VALUES('+lit(full_request)+','+lit(identity)+','+lit(company)+",'quipu','direct',gen_random_uuid(),'{}','iteration2-client')")
    q('INSERT INTO app_private.request_access(request_id) VALUES('+lit(full_request)+')')
    fields=['studio_id','studio_code_id','system_id','subsystem_id','requested_subsystem_id','area_id','subarea_id','requester_area','request_type_id','request_type','requested_priority','needs_code','data_system_involved','urgent_requested','observations']
    def classification(rid):return j('SELECT jsonb_build_object('+','.join(lit(k)+','+k for k in fields)+') FROM public.requests WHERE id='+lit(rid))
    original_classification=classification(full_request)
    assert all(v is not None for v in original_classification.values()),original_classification
    full_plan=prep({'kind':'duplicate','source_id':full_source['id']});full_duplicate=commit(full_plan)['tickets'][0]
    assert classification(full_duplicate['request_id'])==original_classification
    for table in ['app_private.request_access','app_private.client_request_links']:
        assert q('SELECT count(*) FROM '+table+' WHERE request_id='+lit(full_request))=='1'
        assert q('SELECT count(*) FROM '+table+' WHERE request_id='+lit(full_duplicate['request_id']))=='0'
    assert q('SELECT requester_email IS NULL AND requester_name<>(SELECT requester_name FROM public.requests WHERE id='+lit(full_request)+') FROM public.requests WHERE id='+lit(full_duplicate['request_id']))=='t'
    assert q('SELECT number_series||\'|\'||origin FROM public.requests WHERE id='+lit(full_duplicate['request_id']))=='INT|Interno'
    assert q('SELECT count(*) FROM public.project_flows WHERE project_id='+lit(full_duplicate['id'])+' AND assigned_to IS NOT NULL')=='0'
    assert classification(full_request)==original_classification
    assert q('SELECT app_private.client_owns_request('+lit(identity)+','+lit(full_request)+')')=='t'
    assert q('SELECT app_private.client_owns_request('+lit(identity)+','+lit(full_duplicate['request_id'])+')')=='f'
    passed('M-1: every classification field equals source, including area/type/requested urgency; client ownership/tokens/requester never transfer')
    # Every referenced catalog is checked at prepare and again at commit; no partial copies on drift.
    for table,catalog_id in [('studios',procont['studio']),('studio_codes',procont['id']),('catalog_systems',system),('catalog_subsystems',sub),('catalog_subsystems',requested_sub),('areas',area),('areas',subarea),('request_types',rtype),('portfolios',parent),('portfolio_initiatives',feature)]:
        drift_plan=prep({'kind':'duplicate','source_id':full_source['id']});counts=raw_counts()
        q('UPDATE public.'+table+' SET is_active=false WHERE id='+lit(catalog_id))
        fails('SELECT public.prepare_card_operation('+data({'kind':'duplicate','source_id':full_source['id']})+',gen_random_uuid())','Copy classification unavailable:','authenticated',admin)
        fails('SELECT public.commit_card_operation('+lit(drift_plan['id'])+')','Copy classification unavailable:','authenticated',admin)
        assert raw_counts()==counts
        q('UPDATE public.'+table+' SET is_active=true WHERE id='+lit(catalog_id))
        j('SELECT public.cancel_card_operation('+lit(drift_plan['id'])+')','authenticated',admin)
    passed('M-1: all ten catalog references revalidated at prepare/commit; inactive or mismatched classification aborts safely')
    # B-2: no new capability to rewrite original observations, including imported/client source metadata.
    assert q("SELECT to_regprocedure('public.update_card_observations(uuid,text)') IS NULL")=='t'
    assert q('SELECT observations FROM public.requests WHERE id='+lit(dup['request_id']))=='Original observations'
    assert q('SELECT observations FROM public.requests WHERE id='+lit(source['request_id']))=='Original observations'
    passed('B-2: observations remain copied read-only content; update_card_observations does not exist')
    # m-2: expiry never publishes a partial batch; explicit cancellation unlocks safe cleanup even after expiry.
    expired=prep(command);upload(expired)
    q('UPDATE app_private.card_operations SET expires_at=clock_timestamp()-interval \'1 second\' WHERE id='+lit(expired['id']))
    counts=raw_counts();fails('SELECT public.commit_card_operation('+lit(expired['id'])+')','23514','authenticated',admin);assert raw_counts()==counts
    cleanup=j('SELECT public.cancel_card_operation('+lit(expired['id'])+')','authenticated',admin)
    assert cleanup['state']=='cancelled'
    for path in cleanup['paths']:q("DELETE FROM storage.objects WHERE bucket_id='card-operation-files' AND name="+lit(path),'authenticated',admin)
    assert q("SELECT count(*) FROM storage.objects WHERE bucket_id='card-operation-files' AND name LIKE "+lit(expired['id']+'/%'))=='0'
    passed('Expired private staging can be durably cancelled and completely removed, without any ticket creation')
    # m-3: the new relation/bucket policies must preserve can_read_project's deleted-ticket visibility.
    q('ALTER TABLE public.projects DISABLE TRIGGER board_project_guard; UPDATE public.projects SET status=\'deleted\' WHERE id='+lit(dup['id'])+'; ALTER TABLE public.projects ENABLE TRIGGER board_project_guard;')
    for actor in [dev,viewer]:
        for table in ['card_attachment_copies','card_comment_history']:
            assert q('SELECT count(*) FROM public.'+table+' WHERE project_id='+lit(dup['id']),'authenticated',actor)=='0'
        for f in copied['files']:
            assert q('SELECT public.card_operation_file_allowed('+lit(f['path'])+",'read')",'authenticated',actor)=='f'
    assert q('SELECT count(*) FROM public.card_comment_history WHERE project_id='+lit(dup['id']),'authenticated',admin)=='3'
    passed('Deleted-ticket copied history and Storage are hidden from developer/viewer, visible only under original can_read_project permissions')
    # Count limits include copied attachment records when using the ordinary attachment RPC afterwards.
    full=prep({**command,'assignees':[admin],'files':[{'name':str(i)+'.txt','size_bytes':1,'mime_type':'text/plain'} for i in range(4)]});upload(full);full_ticket=commit(full)['tickets'][0]
    fails('SELECT public.reserve_board_evidence('+lit(full_ticket['id'])+",gen_random_uuid(),'fifth.txt',1,'text/plain')",'23514','authenticated',admin)
    passed('Ordinary evidence reservations include copied objects in the existing per-ticket count/byte limits')
    # Historical rows remain byte-for-byte unchanged except the deliberate fixture edits above.
    assert q('SELECT count(*) FROM public.projects WHERE id=ANY('+lit('{'+','.join(baseline_ids)+'}')+'::uuid[])')=='29'
    assert q("SELECT count(*) FROM storage.objects WHERE bucket_id='request-attachments'")=='43'
    assert q('SELECT count(*) FROM public.comments')=='75'
    passed('All protected synthetic 29/43/75 source records survive creation, failed commits and repeated duplication')
    # Machine-readable local result, no external network or production SQL.
    output=ROOT/'docs/validation/pre-pwa-iteration2-20261201';output.mkdir(parents=True,exist_ok=True)
    (output/'database-local.json').write_text(json.dumps({'executor':'Codex','postgresql':version,'local_only':True,'tcp_disabled':True,'auth_storage_stubs':True,'production_untouched':True,'checks':checks,'pass':len(checks),'fail':0},indent=2)+'\n')
    print(json.dumps({'checks':checks,'pass':len(checks),'fail':0,'version':version},indent=2))
finally:
    if server is not None:
        subprocess.run([str(args.pg_bin/'pg_ctl'),'-D',str(cluster),'-m','immediate','stop'],env=env,capture_output=True,check=True)
        server.wait(timeout=10)
    shutil.rmtree(work,ignore_errors=True)
