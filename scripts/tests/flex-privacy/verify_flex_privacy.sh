#!/usr/bin/env bash
# Exact candidate on disposable PostgreSQL + actual PostgREST JWT roles. No shared database.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d); export PGHOST=$D PGPORT=55445 PGUSER=postgres PGDATABASE=postgres
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$D"; fi
pg_admin(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
pg_admin initdb -D $D/data -U postgres -A trust >/dev/null
pg_admin pg_ctl -D $D/data -o "-k $D -p 55445 -c listen_addresses='127.0.0.1'" -l $D/log start -w >/dev/null
PGRST_PID=''
cleanup(){ if [ -n "$PGRST_PID" ]; then kill "$PGRST_PID" >/dev/null 2>&1 || true; fi; pg_admin pg_ctl -D $D/data stop -m fast >/dev/null; rm -rf "$D"; }
trap cleanup EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q -f scripts/tests/flex-privacy/fixture.sql >/dev/null
# Reproduce the reported future-private exposure before applying the candidate.
q -At -c "SET ROLE anon; SELECT (SELECT count(*) FROM public.live_streams WHERE is_private=true),(SELECT count(*) FROM public.stream_collab_participants WHERE stream_id=(SELECT id FROM public.live_streams WHERE is_private=true)),(SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id=(SELECT id FROM public.live_streams WHERE is_private=true))" | grep -qx '1|2|2'
q -f release-candidates/flex-privacy/0071_private_flex_and_phone_camera.sql >/dev/null
PUBLIC=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
PRIVATE=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb
HOST=11111111-1111-4111-8111-111111111111
VIEWER=22222222-2222-4222-8222-222222222222
INVITEE=33333333-3333-4333-8333-333333333333
ACCEPTED=44444444-4444-4444-8444-444444444444
UNRELATED=55555555-5555-4555-8555-555555555555
REMOVED=66666666-6666-4666-8666-666666666666
ADMIN=77777777-7777-4777-8777-777777777777
STAFF_OWNER=88888888-8888-4888-8888-888888888888
as_user(){ printf "SET ROLE authenticated; SET test.uid='%s'; %s" "$1" "$2"; }
expect_count(){ local expected=$1; local sql=$2; q -At -c "$sql" | grep -qx "$expected"; }
expect_failure(){ local expected=$1; shift; set +e; "$@" >$D/expected-denial.log 2>&1; local status=$?; set -e; [ $status -ne 0 ]; grep -q "$expected" $D/expected-denial.log; }

# Anonymous and ordinary viewers: public Flex remains visible; private metadata is absent.
for identity in anon viewer invitee unrelated; do
  case $identity in
    anon) PREFIX="SET ROLE anon;";;
    viewer) PREFIX="SET ROLE authenticated; SET test.uid='$VIEWER';";;
    invitee) PREFIX="SET ROLE authenticated; SET test.uid='$INVITEE';";;
    unrelated) PREFIX="SET ROLE authenticated; SET test.uid='$UNRELATED';";;
  esac
  expect_count 1 "$PREFIX SELECT count(*) FROM public.live_streams WHERE id='$PUBLIC'"
  expect_count 0 "$PREFIX SELECT count(*) FROM public.live_streams WHERE id='$PRIVATE'"
  expect_count 1 "$PREFIX SELECT count(*) FROM public.stream_collab_participants WHERE stream_id='$PUBLIC'"
  expect_count 0 "$PREFIX SELECT count(*) FROM public.stream_collab_participants WHERE stream_id='$PRIVATE'"
  expect_count 1 "$PREFIX SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PUBLIC'"
  expect_count 0 "$PREFIX SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE'"
done
# Host, accepted participant and admin see the private room and its metadata.
for uid in $HOST $ACCEPTED $ADMIN $STAFF_OWNER; do
  expect_count 1 "$(as_user $uid "SELECT count(*) FROM public.live_streams WHERE id='$PRIVATE'")"
  expect_count 2 "$(as_user $uid "SELECT count(*) FROM public.stream_collab_participants WHERE stream_id='$PRIVATE'")"
  expect_count 2 "$(as_user $uid "SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE'")"
done
# Pending invite is not acceptance; direct self-insert cannot manufacture access.
expect_failure 'row-level security' q -c "$(as_user $UNRELATED "INSERT INTO public.stream_collab_participants(stream_id,user_id,username) VALUES('$PRIVATE','$UNRELATED','intruder')")"
# Removal deletes the track atomically and revokes room/participant/track visibility immediately.
q -c "DELETE FROM public.stream_collab_participants WHERE stream_id='$PRIVATE' AND user_id='$REMOVED'" >/dev/null
expect_count 0 "SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE' AND user_id='$REMOVED'"
expect_count 0 "$(as_user $REMOVED "SELECT count(*) FROM public.live_streams WHERE id='$PRIVATE'")"
expect_count 0 "$(as_user $REMOVED "SELECT count(*) FROM public.stream_collab_participants WHERE stream_id='$PRIVATE'")"
expect_count 0 "$(as_user $REMOVED "SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE'")"
q -At -c "$(as_user $ACCEPTED "UPDATE public.stream_cohost_tracks SET is_audio_enabled=false WHERE stream_id='$PRIVATE' AND user_id='$ACCEPTED'; SELECT is_audio_enabled FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE' AND user_id='$ACCEPTED'")" | grep -qx f

# Actual PostgREST JWT checks for every role class after removal.
cat >$D/postgrest.conf <<'CONF'
db-uri = "postgresql://postgres@127.0.0.1:55445/postgres?sslmode=disable"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "fixture-only-secret-at-least-32-characters"
server-port = 55446
CONF
nix shell nixpkgs#postgrest -c postgrest $D/postgrest.conf >$D/postgrest.log 2>&1 & PGRST_PID=$!
for i in $(seq 1 50); do if curl -fsS http://127.0.0.1:55446/ >/dev/null 2>&1; then break; fi; python3 -c 'import time;time.sleep(.1)'; done
jwt_for(){ python3 - "$1" <<'PY'
import base64,hashlib,hmac,json,sys,time
secret=b'fixture-only-secret-at-least-32-characters'
def b64(x): return base64.urlsafe_b64encode(json.dumps(x,separators=(',',':')).encode()).rstrip(b'=').decode()
h=b64({'alg':'HS256','typ':'JWT'}); p=b64({'role':'authenticated','sub':sys.argv[1],'exp':int(time.time())+3600})
sig=base64.urlsafe_b64encode(hmac.new(secret,f'{h}.{p}'.encode(),hashlib.sha256).digest()).rstrip(b'=').decode()
print(f'{h}.{p}.{sig}')
PY
}
# Use compact response files without printing any session identifiers or metadata.
check_http(){ local token=$1; local table=$2; local filter=$3; local expected=$4; local auth=(); if [ -n "$token" ]; then auth=(-H "Authorization: Bearer $token"); fi; curl -fsS "http://127.0.0.1:55446/$table?select=id&$filter" "${auth[@]}" >$D/response.json; python3 - "$D/response.json" "$expected" <<'PY'
import json,sys
rows=json.load(open(sys.argv[1])); assert len(rows)==int(sys.argv[2]), len(rows)
PY
}
for uid in $VIEWER $INVITEE $UNRELATED $REMOVED; do TOKEN=$(jwt_for $uid); check_http $TOKEN live_streams "id=eq.$PRIVATE" 0; check_http $TOKEN stream_collab_participants "stream_id=eq.$PRIVATE" 0; check_http $TOKEN stream_cohost_tracks "stream_id=eq.$PRIVATE" 0; done
for uid in $HOST $ACCEPTED $ADMIN $STAFF_OWNER; do TOKEN=$(jwt_for $uid); check_http $TOKEN live_streams "id=eq.$PRIVATE" 1; check_http $TOKEN stream_collab_participants "stream_id=eq.$PRIVATE" 1; check_http $TOKEN stream_cohost_tracks "stream_id=eq.$PRIVATE" 1; done
check_http '' live_streams "id=eq.$PUBLIC" 1
check_http '' live_streams "id=eq.$PRIVATE" 0
check_http '' stream_collab_participants "stream_id=eq.$PUBLIC" 1
check_http '' stream_cohost_tracks "stream_id=eq.$PUBLIC" 1

# Phone hashes only: live + unexpired succeeds; wrong/expired/revoked/paused/ended fails.
HASH=84e0c0eafaa95a34c293f278ac52e45ce537bab5e752a00e6959a13ae103b65a
WRONG=0000000000000000000000000000000000000000000000000000000000000000
q -At -c "$(as_user $HOST "SELECT public.start_phone_camera_session('$PRIVATE','$HASH')")" | grep -q '"allowed": true'
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$HASH'))->>'allowed'" | grep -qx true
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$WRONG'))->>'allowed'" | grep -qx false
expect_failure 'Only the host' q -c "$(as_user $UNRELATED "SELECT public.start_phone_camera_session('$PRIVATE','$HASH')")"
q -At -c "$(as_user $UNRELATED "SELECT public.revoke_phone_camera_session('$PRIVATE')")" | grep -qx f
q -c "UPDATE public.live_stream_credentials SET phone_camera_expires_at=now()-interval '1 second' WHERE stream_id='$PRIVATE'" >/dev/null
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$HASH'))->>'allowed'" | grep -qx false
q -c "UPDATE public.live_streams SET status='paused',is_active=false WHERE id='$PRIVATE'" >/dev/null
expect_count 0 "SELECT count(*) FROM public.live_stream_credentials WHERE stream_id='$PRIVATE' AND phone_camera_token_hash IS NOT NULL"
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$HASH'))->>'allowed'" | grep -qx false
q -c "UPDATE public.live_streams SET status='live',is_active=true WHERE id='$PRIVATE'" >/dev/null
q -c "$(as_user $HOST "SELECT public.start_phone_camera_session('$PRIVATE','$HASH')")" >/dev/null
q -At -c "$(as_user $HOST "SELECT public.revoke_phone_camera_session('$PRIVATE')")" | grep -qx t
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$HASH'))->>'allowed'" | grep -qx false
q -c "$(as_user $HOST "SELECT public.start_phone_camera_session('$PRIVATE','$HASH')")" >/dev/null
q -c "UPDATE public.live_streams SET status='ended',is_active=false WHERE id='$PRIVATE'" >/dev/null
expect_count 0 "SELECT count(*) FROM public.stream_cohost_tracks WHERE stream_id='$PRIVATE'"
expect_count 0 "SELECT count(*) FROM public.live_stream_credentials WHERE stream_id='$PRIVATE' AND phone_camera_token_hash IS NOT NULL"
q -At -c "SET ROLE anon; SELECT (public.authorize_phone_camera('$PRIVATE','$HASH'))->>'allowed'" | grep -qx false
printf 'PASS anon/viewer/invitee/accepted/removed/host/admin private+public RLS; actual PostgREST JWTs; participant/track revocation; live-only hashed phone token with wrong/expired/revoked/paused/ended denial.\n'
