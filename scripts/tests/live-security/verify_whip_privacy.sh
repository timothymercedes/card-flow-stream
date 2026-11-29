#!/usr/bin/env bash
# Real candidate SQL on a throwaway local PostgreSQL. No shared database connection.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d); export PGHOST=$D PGPORT=55439 PGUSER=postgres PGDATABASE=postgres
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$D"; fi
pg_admin(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
pg_admin initdb -D $D/data -U postgres -A trust >/dev/null
pg_admin pg_ctl -D $D/data -o "-k $D -p 55439 -c listen_addresses=''" -l $D/log start -w >/dev/null
PGRST_PID=''
cleanup(){
  if [ -n "$PGRST_PID" ]; then kill "$PGRST_PID" >/dev/null 2>&1 || true; fi
  pg_admin pg_ctl -D $D/data stop -m fast >/dev/null
  rm -rf "$D"
}
trap cleanup EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT COALESCE(
  nullif(current_setting('request.jwt.claim.sub',true),''),
  nullif((nullif(current_setting('request.jwt.claims',true),'')::jsonb)->>'sub',''),
  nullif(current_setting('test.uid',true),'')
)::uuid $$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated,service_role;
CREATE TABLE public.live_streams(
  id uuid PRIMARY KEY, seller_id uuid NOT NULL, status text NOT NULL, is_demo boolean NOT NULL DEFAULT false,
  mode text, title text, is_private boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT false,
  cf_playback_hls text, cf_whip_url text
);
CREATE TABLE public.live_stream_credentials(
  stream_id uuid PRIMARY KEY REFERENCES public.live_streams(id) ON DELETE CASCADE,
  cf_live_input_id text, cf_rtmps_url text, cf_stream_key text
);
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY public_read ON public.live_streams FOR SELECT USING (true);
ALTER TABLE public.live_stream_credentials ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads own stream credentials" ON public.live_stream_credentials FOR SELECT
USING (EXISTS (SELECT 1 FROM public.live_streams ls WHERE ls.id=stream_id AND ls.seller_id=auth.uid()));
GRANT SELECT ON public.live_streams TO anon,authenticated,service_role;
GRANT SELECT ON public.live_stream_credentials TO authenticated,service_role;
INSERT INTO public.live_streams
SELECT ('00000000-0000-4000-8000-'||lpad(to_hex(g),12,'0'))::uuid,
  '11111111-1111-4111-8111-111111111111','ended',false,
  CASE WHEN g<=55 THEN 'auction' ELSE 'show_off' END,'Fixture',false,false,
  'https://fixtures.invalid/playback/'||g||'.m3u8',
  'https://fixtures.invalid/fixture-secret-'||g||'/webRTC/publish'
FROM generate_series(1,61) g;
INSERT INTO public.live_stream_credentials(stream_id,cf_live_input_id)
SELECT id,md5(id::text) FROM public.live_streams;
INSERT INTO public.live_streams VALUES(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111',
  'live',false,'auction','Open fixture',false,true,'https://fixtures.invalid/open.m3u8',null);
SQL
# Reproduce the owner-reported anonymous count on fake values before the cutover.
q -At -c 'SET ROLE anon; SELECT count(*) FROM public.live_streams WHERE cf_whip_url IS NOT NULL' | grep -qx '61'
# Active non-demo WHIP must fail before adding/backfilling/dropping anything.
q <<'SQL'
INSERT INTO public.live_streams VALUES(
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111',
  'paused',false,'auction','Paused fixture',false,false,'https://fixtures.invalid/paused.m3u8','https://fixtures.invalid/active-secret/webRTC/publish');
INSERT INTO public.live_stream_credentials(stream_id) VALUES('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
SQL
set +e
q -f release-candidates/live-whip-security/0069_live_stream_whip_privacy.sql >$D/active-refusal.log 2>&1
refusal_status=$?
set -e
if [ "$refusal_status" = 0 ]; then echo 'FAIL active non-demo WHIP was not refused'; exit 1; fi
grep -q 'coordinated host-session cutover' $D/active-refusal.log
q <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='live_streams' AND column_name='cf_whip_url') THEN RAISE EXCEPTION 'refusal lost public column'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='live_stream_credentials' AND column_name='cf_whip_url') THEN RAISE EXCEPTION 'refusal partially added private column'; END IF;
END $$;
SQL
q -c "DELETE FROM public.live_streams WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'" >/dev/null
q -f release-candidates/live-whip-security/0069_live_stream_whip_privacy.sql
q <<'SQL'
DO $$ BEGIN
  IF (SELECT count(*) FROM public.live_stream_credentials WHERE cf_whip_url IS NOT NULL)<>61 THEN RAISE EXCEPTION 'private count'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='live_streams' AND column_name='cf_whip_url') THEN RAISE EXCEPTION 'public column remains'; END IF;
END $$;
SQL
expect_failure(){ if q "$@" >/dev/null 2>&1; then echo "FAIL expected denial: $*"; exit 1; fi; }
q -At -c 'SET ROLE anon; SELECT count(*) FROM public.live_streams WHERE cf_playback_hls IS NOT NULL' | grep -qx '62'
expect_failure -c 'SET ROLE anon; SELECT cf_whip_url FROM public.live_streams LIMIT 1'
expect_failure -c 'SET ROLE anon; SELECT cf_whip_url FROM public.live_stream_credentials LIMIT 1'
q -At -c "SET ROLE authenticated; SET test.uid='11111111-1111-4111-8111-111111111111'; SELECT count(*) FROM public.live_stream_credentials WHERE cf_whip_url IS NOT NULL" | grep -qx '61'
for viewer in '22222222-2222-4222-8222-222222222222' '33333333-3333-4333-8333-333333333333'; do
  q -At -c "SET ROLE authenticated; SET test.uid='$viewer'; SELECT count(*) FROM public.live_stream_credentials WHERE cf_whip_url IS NOT NULL" | grep -qx '0'
done
q -At -c 'SET ROLE service_role; SELECT count(*) FROM public.live_stream_credentials WHERE cf_whip_url IS NOT NULL' | grep -qx '61'

# Actual PostgREST HTTP checks with fixture-only JWTs; responses select IDs, never WHIP values.
cat >"$D/postgrest.conf" <<'CONF'
db-uri = "postgresql://postgres@127.0.0.1:55443/postgres?sslmode=disable"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "fixture-only-secret-at-least-32-characters"
server-port = 55443
CONF
# PostgREST listens on TCP while PostgreSQL stays socket-only.
sed -i "s#127.0.0.1:55443#127.0.0.1:55439#" "$D/postgrest.conf"
# Start a socket-only PostgreSQL TCP endpoint solely for the disposable PostgREST process.
pg_admin pg_ctl -D $D/data -o "-k $D -p 55439 -c listen_addresses='127.0.0.1'" -l $D/log restart -w >/dev/null
nix shell nixpkgs#postgrest -c postgrest "$D/postgrest.conf" >"$D/postgrest.log" 2>&1 & PGRST_PID=$!
for i in $(seq 1 50); do
  if curl -fsS http://127.0.0.1:55443/ >/dev/null 2>&1; then break; fi
  if ! kill -0 "$PGRST_PID" 2>/dev/null; then cat "$D/postgrest.log"; exit 1; fi
  python3 -c 'import time;time.sleep(.1)'
done
jwt_for(){
  python3 - "$1" <<'PY'
import base64,hashlib,hmac,json,sys,time
secret=b'fixture-only-secret-at-least-32-characters'
def b64(x): return base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
h=b64({'alg':'HS256','typ':'JWT'}); p=b64({'role':'authenticated','sub':sys.argv[1],'exp':int(time.time())+3600})
sig=base64.urlsafe_b64encode(hmac.new(secret,f'{h}.{p}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode()
print(f'{h}.{p}.{sig}')
PY
}
OWNER_TOKEN=$(jwt_for '11111111-1111-4111-8111-111111111111')
VIEWER_TOKEN=$(jwt_for '22222222-2222-4222-8222-222222222222')
CODE=$(curl -sS -o "$D/anon-whip.json" -w '%{http_code}' 'http://127.0.0.1:55443/live_streams?select=cf_whip_url&cf_whip_url=not.is.null')
[ "$CODE" = '400' ] || { echo "FAIL anonymous public-WHIP query HTTP $CODE"; exit 1; }
CODE=$(curl -sS -o "$D/public-playback.json" -w '%{http_code}' 'http://127.0.0.1:55443/live_streams?select=id&cf_playback_hls=not.is.null')
[ "$CODE" = '200' ]
python3 - "$D/public-playback.json" <<'PY'
import json,sys
assert len(json.load(open(sys.argv[1]))) == 62
PY
CODE=$(curl -sS -o "$D/owner-private.json" -w '%{http_code}' 'http://127.0.0.1:55443/live_stream_credentials?select=stream_id&cf_whip_url=not.is.null' -H "Authorization: Bearer $OWNER_TOKEN")
[ "$CODE" = '200' ]
python3 - "$D/owner-private.json" <<'PY'
import json,sys
assert len(json.load(open(sys.argv[1]))) == 61
PY
curl -fsS 'http://127.0.0.1:55443/live_stream_credentials?select=stream_id&cf_whip_url=not.is.null' -H "Authorization: Bearer $VIEWER_TOKEN" >"$D/viewer-private.json"
[ "$(cat "$D/viewer-private.json")" = '[]' ]
CODE=$(curl -sS -o "$D/anon-private.json" -w '%{http_code}' 'http://127.0.0.1:55443/live_stream_credentials?select=stream_id')
case "$CODE" in 401|403) ;; *) echo "FAIL anonymous private credential HTTP $CODE"; exit 1;; esac
printf 'PASS active cutover refusal; 61 private WHIP rows preserved; public column removed; actual anon PostgREST public-column query 400 and public playback count 62; owner HTTP count 61; viewer/anon denied.\n'
