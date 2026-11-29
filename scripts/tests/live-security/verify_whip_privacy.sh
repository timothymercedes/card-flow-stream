#!/usr/bin/env bash
# Real candidate SQL on a throwaway local PostgreSQL. No shared database connection.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE
D=$(mktemp -d); export PGHOST=$D PGPORT=55439 PGUSER=postgres PGDATABASE=postgres
if [ "$(id -u)" = 0 ]; then chown lovable:lovable "$D"; fi
pg_admin(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
pg_admin initdb -D $D/data -U postgres -A trust >/dev/null
pg_admin pg_ctl -D $D/data -o "-k $D -p 55439 -c listen_addresses=''" -l $D/log start -w >/dev/null
trap 'pg_admin pg_ctl -D $D/data stop -m fast >/dev/null; rm -rf "$D"' EXIT
q(){ psql -X -q -v ON_ERROR_STOP=1 "$@"; }
q <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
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
printf 'PASS active cutover refusal; 61 private WHIP rows preserved; public column removed; anon/viewer/cohost denied; host/service read; public playback count 62.\n'
