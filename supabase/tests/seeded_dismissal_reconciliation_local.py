#!/usr/bin/env python3
"""Reconciliación PR #15 en PostgreSQL 17 aislado (sin TCP, sin datos reales).

1. Base «existing»: main + historia aplicada en producción (200823 no-op, 214016, 214035). Demuestra que la excepción por
   variable de sesión existía, aplica 20261201160000 y comprueba que desaparece sin alterar registros previos.
2. Base «clean»: instalación limpia con todas las migraciones del repositorio, sin fallos y con el mismo estado de seguridad.
"""
import argparse, getpass, json, os, subprocess, tempfile, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pg-bin', type=Path, required=True)
parser.add_argument('--runtime-lib', type=Path, required=True)
args = parser.parse_args()
work = Path(tempfile.mkdtemp(prefix='procont-pr15-', dir='/tmp'))
cluster, socket = work/'cluster', work/'socket'
socket.mkdir(mode=0o700)
env = {k: v for k, v in os.environ.items() if not k.startswith('PG')}
env.update(LD_LIBRARY_PATH=str(args.runtime_lib), PGPASSFILE=str(work/'no-password'), PGSERVICEFILE=str(work/'no-service'))
PORT, owner = '55524', 'procont_pr15_owner'
FIX = '20261201160000_remove_seeded_dismissal_bypass.sql'
GUC = 'app_private.dismiss_seeded_test_request'
checks, server = [], None


def lit(v):
    return 'NULL' if v is None else "'"+str(v).replace("'", "''")+"'"


def q(text, db='postgres', role=owner):
    cmd = [str(args.pg_bin/'psql'), '-X', '--no-password', '-v', 'ON_ERROR_STOP=1', '-Atq', '-h', str(socket), '-p', PORT,
           '-U', getpass.getuser(), '-d', db]
    r = subprocess.run(cmd, input=(f'SET ROLE {role};\n' if role else '')+text, env=env, text=True, capture_output=True)
    if r.returncode:
        raise RuntimeError(r.stderr)
    return r.stdout.strip()


def fails(text, needle, db):
    try:
        q(text, db)
    except RuntimeError as e:
        assert needle in str(e), str(e)
        return
    raise AssertionError('expected failure: '+needle)


def passed(name):
    checks.append(name)
    print('PASS '+name, flush=True)


def prepare(db):
    q(f'CREATE DATABASE {db} OWNER {owner}', 'postgres', None)
    q((ROOT/'supabase/tests/support/auth_stub.sql').read_text(), db, None)
    q(f'ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz; GRANT USAGE ON SCHEMA auth TO {owner}; '
      f'GRANT SELECT(id,email,raw_user_meta_data,email_confirmed_at),REFERENCES(id) ON auth.users TO {owner}; '
      f'ALTER PUBLICATION supabase_realtime OWNER TO {owner};', db, None)
    q(f'''CREATE SCHEMA storage AUTHORIZATION {owner};
      CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text REFERENCES storage.buckets(id),name text,owner uuid,created_at timestamptz DEFAULT now(),metadata jsonb DEFAULT '{{}}'::jsonb);
      ALTER TABLE storage.buckets OWNER TO {owner}; ALTER TABLE storage.objects OWNER TO {owner};
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO anon,authenticated; GRANT SELECT,INSERT ON storage.objects TO anon,authenticated;''', db, None)


def pending_request(db, title):
    studio = q('SELECT id FROM public.studios WHERE is_active ORDER BY name LIMIT 1', db)
    system = q('SELECT id FROM public.catalog_systems WHERE is_active ORDER BY name LIMIT 1', db)
    return q('INSERT INTO public.requests(requester_name,request_type,title,description,origin,studio_id,system_id) VALUES('
             f"'Sintético PR15','Problema',{lit(title)},'Fixture local sin datos reales','Interno',{lit(studio)},{lit(system)}) RETURNING id", db)


def security_state(db):
    src = q("SELECT string_agg(prosrc,'\n') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "
            "WHERE n.nspname='app_private' AND p.proname IN('guard_request_classification','log_request_event')", db)
    rpc = q("SELECT count(*) FROM pg_proc WHERE proname='dismiss_seeded_test_request'", db)
    con = q("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='request_events_action_check'", db)
    return src, rpc, con


try:
    subprocess.run([str(args.pg_bin/'initdb'), '-D', str(cluster), '-A', 'trust', '--locale=C.UTF-8', '-E', 'UTF8'],
                   env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    with (work/'server.log').open('w') as log:
        server = subprocess.Popen([str(args.pg_bin/'postgres'), '-D', str(cluster), '-c', 'listen_addresses=',
                                   '-c', f'unix_socket_directories={socket}', '-c', 'wal_level=logical', '-p', PORT],
                                  env=env, stdout=log, stderr=log)
    for _ in range(100):
        try:
            q('SELECT 1', 'postgres', None); break
        except RuntimeError:
            if server.poll() is not None: raise
            time.sleep(.05)
    assert q('SHOW listen_addresses', 'postgres', None) == '' and q('SHOW server_version', 'postgres', None).startswith('17.')
    q(f'CREATE ROLE {owner} NOLOGIN; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; '
      'CREATE ROLE service_role NOLOGIN BYPASSRLS;', 'postgres', None)
    paths = sorted((ROOT/'supabase/migrations').glob('*.sql'))
    names = [p.name for p in paths]
    assert FIX in names and all(n < FIX for n in names if n.startswith('2026113')), names
    history = [p for p in paths if p.name < FIX]
    assert sum(p.name.startswith('2026113') for p in history) == 3, [p.name for p in history]
    passed(f'Repositorio con {len(history)} versiones previas a la correctiva (22 main + 3 reconciliadas)')

    # 1. Base existente: mismo orden que producción.
    prepare('existing')
    for p in history: q(p.read_text(), 'existing')
    src, rpc, con = security_state('existing')
    assert GUC in src and rpc == '1' and 'test_record_dismissed' in con
    proof = pending_request('existing', 'Prueba de la excepción previa')
    q(f"SET {GUC} = {lit(proof)}; UPDATE public.requests SET status='rejected',rejection_reason='fixture' WHERE id={lit(proof)};", 'existing')
    assert q(f"SELECT count(*) FROM public.request_events WHERE request_id={lit(proof)} AND action='test_record_dismissed'", 'existing') == '1'
    passed('Antes de la correctiva la variable de sesión omitía la validación y registraba test_record_dismissed (riesgo S-1 reproducido)')
    victim = pending_request('existing', 'Debe seguir protegida')
    fingerprint = "SELECT md5(jsonb_agg(to_jsonb(r) ORDER BY r.id)::text) FROM public.requests r"
    events_fp = "SELECT md5(jsonb_agg(to_jsonb(e) ORDER BY e.id)::text) FROM public.request_events e"
    before = (q(fingerprint, 'existing'), q(events_fp, 'existing'))
    q((ROOT/'supabase/migrations'/FIX).read_text(), 'existing')
    assert (q(fingerprint, 'existing'), q(events_fp, 'existing')) == before
    passed('La correctiva es solo DDL: solicitudes y eventos (incluido test_record_dismissed) idénticos por huella')
    src, rpc, con = security_state('existing')
    assert 'current_setting' not in src and GUC not in src and rpc == '0' and 'test_record_dismissed' in con
    assert 'Subproyecto requerido para aceptar' in src and 'El código no corresponde al estudio activo' in src
    passed('Sin excepción por variable de sesión, RPC puntual eliminada, restricción con test_record_dismissed y mensajes originales')
    fails(f"SET {GUC} = {lit(victim)}; UPDATE public.requests SET status='rejected',rejection_reason='fixture' WHERE id={lit(victim)};",
          'Asignar el código interno del estudio antes de aceptar o rechazar', 'existing')
    assert q(f"SELECT status FROM public.requests WHERE id={lit(victim)}", 'existing') == 'pending'
    passed('Prueba negativa S-1b: con la variable fijada, la decisión sin código de estudio se rechaza y la solicitud sigue pendiente')

    # 2. Instalación limpia: todas las migraciones del repositorio.
    prepare('clean')
    for p in paths: q(p.read_text(), 'clean')
    src, rpc, con = security_state('clean')
    assert 'current_setting' not in src and rpc == '0' and 'test_record_dismissed' in con
    assert q("SELECT count(*) FROM public.requests", 'clean') == '0'
    passed(f'Instalación limpia de {len(paths)} migraciones sin fallos: el no-op 200823 no repite la purga y el estado de seguridad coincide')
    print(json.dumps({'pass': len(checks), 'fail': 0, 'checks': checks}, ensure_ascii=False, indent=1))
except Exception:
    print('FAIL', flush=True)
    if (work/'server.log').exists(): print((work/'server.log').read_text()[-2000:])
    raise
finally:
    if server and server.poll() is None:
        server.terminate(); server.wait(timeout=10)
