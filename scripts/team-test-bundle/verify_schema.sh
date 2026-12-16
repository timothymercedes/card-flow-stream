#!/usr/bin/env bash
# Rehearses the baseline on a throwaway empty database shaped like a new backend (same sign-in and file tables, same
# roles), applies every part in order stopping at the first error, loads the example data, and compares the result with
# the counts taken from the draft. Touches nothing but its own temporary folder.
# Usage: verify_schema.sh <baseline dir> <fixtures dir>
set -euo pipefail
B="$1"; F="${2:-}"
# A complete database program (the /usr/bin copy cannot start a new database in this sandbox).
PGBIN=$(ls -d /nix/store/*-postgresql-1*/bin 2>/dev/null | head -1 || true); [ -z "$PGBIN" ] || export PATH="$PGBIN:$PATH"
if [ -z "${PLATFORM_SQL:-}" ]; then
  # Read the draft once (sign-in and file table structure, permission counts), then continue without any connection to it.
  W=$(mktemp -d); cp -r "$B" "$W/baseline"; [ -z "$F" ] || cp -r "$F" "$W/fixtures"; cp "$0" "$W/verify.sh"
  pg_dump -s --no-owner -n auth -n storage -d "$DATABASE_URL" 2>/dev/null | grep -v '^\\' | grep -v 'sandbox_exec' > "$W/platform.sql"
  psql -d "$DATABASE_URL" -AtXq -c "select kind||' '||role||' '||n from (select 'table' kind, r.rolname role, count(*) n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and c.relkind in ('r','v','p') and r.rolname in ('anon','authenticated','service_role') group by 2 union all select 'column', r.rolname, count(*) from pg_attribute t join pg_class c on c.oid=t.attrelid join pg_namespace ns on ns.oid=c.relnamespace cross join lateral aclexplode(t.attacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and r.rolname in ('anon','authenticated','service_role') group by 2 union all select 'function', r.rolname, count(*) from pg_proc f join pg_namespace ns on ns.oid=f.pronamespace left join pg_depend d on d.objid=f.oid and d.deptype='e' cross join lateral aclexplode(f.proacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and d.objid is null and r.rolname in ('anon','authenticated','service_role') group by 2) g order by 1" > "$W/draft-grants.txt"
  chown -R 1000:1000 "$W"; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env -u DATABASE_URL -u SUPABASE_DB_URL -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGDATABASE -u PGSSLMODE -u PGSERVICE -u PGSERVICEFILE -u PGPASSFILE \
    HOME="$W" PLATFORM_SQL="$W/platform.sql" DRAFT_GRANTS="$W/draft-grants.txt" bash "$W/verify.sh" "$W/baseline" ${F:+"$W/fixtures"}
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P() { psql -h "$D" -U postgres -d postgres -X -q "$@"; }
# What every new backend already has before the app's structure arrives.
P -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE authenticator NOINHERIT LOGIN;
CREATE ROLE supabase_admin SUPERUSER; CREATE ROLE supabase_auth_admin NOLOGIN; CREATE ROLE supabase_storage_admin NOLOGIN; CREATE ROLE dashboard_user NOLOGIN;
GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA extensions; GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
CREATE PUBLICATION supabase_realtime;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
-- A new backend opens every new table, sequence and function to visitors and members unless told otherwise.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
SQL
# The sign-in and file tables, copied as structure from the draft backend (no rows).
P -f "$PLATFORM_SQL" >"$D/platform.log" 2>&1 || true
P -Atc "select 'platform tables ready: '||count(*) from pg_class c join pg_namespace n on n.oid=relnamespace where (nspname,relname) in (('auth','users'),('storage','objects'),('storage','buckets'))"
fail=0
for f in $(cat "$B/ORDER.txt"); do
  if P -v ON_ERROR_STOP=1 -1 -f "$B/$f" >"$D/out.log" 2>&1; then echo "applied  $f"; else echo "FAILED   $f"; grep -m3 -B1 -A3 "ERROR" "$D/out.log" | cut -c1-300; fail=1; break; fi
done
[ "$fail" = 0 ] || exit 1
if [ -n "$F" ]; then for f in $(cat "$F/ORDER.txt"); do
  if P -v ON_ERROR_STOP=1 -1 -f "$F/$f" >"$D/out.log" 2>&1; then echo "loaded   $f"; else echo "FAILED   $f"; grep -m3 -A3 "ERROR" "$D/out.log" | cut -c1-300; exit 1; fi
done; fi
if [ -n "$F" ] && [ -f "$F/02_team_accounts.sql" ]; then
  # Sign-up rehearsal: four people join (the sign-up steps must give each a profile), then the team accounts file gives roles.
  P -v ON_ERROR_STOP=1 -c "INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data) SELECT gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fx-'||k||'@example.com', jsonb_build_object('username', 'fx'||k) FROM unnest(ARRAY['owner','support','seller','buyer']) k"
  [ "$(P -Atc "select count(*) from public.profiles")" = 4 ] && echo "ok  sign-up gave each of 4 new accounts a profile" || { echo "FAILED sign-up profiles"; exit 1; }
  if P -v ON_ERROR_STOP=1 -1 -f "$F/02_team_accounts.sql" >"$D/out.log" 2>&1; then echo "FAILED the untouched team accounts file must refuse"; exit 1; else echo "ok  untouched team accounts file refuses to run"; fi
  sed -e "s/REPLACE-owner@/fx-owner@/; s/REPLACE-support@/fx-support@/; s/REPLACE-seller1@/fx-seller@/; s/REPLACE-buyer1@example.com',  'buyer'),/fx-buyer@example.com', 'buyer');/" -e "/^  ('REPLACE-/d" "$F/02_team_accounts.sql" > "$D/team.sql"
  P -v ON_ERROR_STOP=1 -1 -f "$D/team.sql" >"$D/out.log" 2>&1 || { echo "FAILED team accounts file"; grep -m2 -A2 ERROR "$D/out.log"; exit 1; }
  got=$(P -Atc "select (select string_agg(role::text, ',' order by role::text) from public.user_roles)||' | '||(select seller_status||','||is_seller from public.profiles p join auth.users u on u.id=p.id where email='fx-seller@example.com')||' | '||(select address_city||','||coalesce(seller_status,'-') from public.profiles p join auth.users u on u.id=p.id where email='fx-buyer@example.com')")
  case "$got" in "owner,support | approved,true | New York,"*) echo "ok  team accounts file: $got";; *) echo "FAILED team accounts result: $got"; exit 1;; esac
  P -v ON_ERROR_STOP=1 -1 -f "$D/team.sql" >/dev/null 2>&1 && echo "ok  team accounts file can be run twice" || { echo "FAILED second run"; exit 1; }
  P -c "DELETE FROM public.user_roles; DELETE FROM auth.users" >/dev/null 2>&1 || true
fi
P -AtF' ' -c "select (select count(*) from pg_tables where schemaname='public') tables, (select count(*) from pg_proc p join pg_namespace n on n.oid=pronamespace left join pg_depend d on d.objid=p.oid and d.deptype='e' where nspname='public' and d.objid is null) functions,
 (select count(*) from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace where nspname='public' and not tgisinternal) triggers, (select count(*) from pg_policies where schemaname='public') access_rules,
 (select count(*) from pg_indexes where schemaname='public') indexes, (select count(*) from pg_views where schemaname='public') views, (select count(*) from pg_type t join pg_namespace n on n.oid=typnamespace where nspname='public' and typtype='e') value_lists,
 (select count(*) from storage.buckets) file_areas, (select count(*) from pg_policies where schemaname='storage') file_rules, (select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public') live_update_tables" > "$D/got.txt"
python3 - "$B/EXPECTED-COUNTS.json" "$D/got.txt" <<'PY'
import json, sys
exp = json.load(open(sys.argv[1])); got = dict(zip(exp.keys(), map(int, open(sys.argv[2]).read().split())))
bad = [k for k in exp if exp[k] != got[k]]
for k in exp: print(f"{'ok ' if exp[k] == got[k] else 'DIFF'} {k}: draft {exp[k]}, fresh database {got[k]}")
sys.exit(1 if bad else 0)
PY
# Tables without row protection, tables browsers can read without sign-in, and rows left behind: reported, not judged.
P -Atc "select 'tables with row protection on: '||count(*) filter (where relrowsecurity)||' of '||count(*) from pg_class c join pg_namespace n on n.oid=relnamespace where nspname='public' and relkind='r'"
P -Atc "select 'rows of people left in the fresh database: '||(select count(*) from auth.users)||' accounts, '||(select count(*) from public.orders)||' orders, '||(select count(*) from public.listings)||' listings'"
# Grants: the same access for visitors, members and the server as in the draft.
P -Atc "select kind||' '||role||' '||n from (select 'table' kind, r.rolname role, count(*) n from pg_class c join pg_namespace ns on ns.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and c.relkind in ('r','v','p') and r.rolname in ('anon','authenticated','service_role') group by 2 union all select 'column', r.rolname, count(*) from pg_attribute t join pg_class c on c.oid=t.attrelid join pg_namespace ns on ns.oid=c.relnamespace cross join lateral aclexplode(t.attacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and r.rolname in ('anon','authenticated','service_role') group by 2 union all select 'function', r.rolname, count(*) from pg_proc f join pg_namespace ns on ns.oid=f.pronamespace left join pg_depend d on d.objid=f.oid and d.deptype='e' cross join lateral aclexplode(f.proacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and d.objid is null and r.rolname in ('anon','authenticated','service_role') group by 2) g order by 1" > "$D/g1.txt"
cp "$DRAFT_GRANTS" "$D/g2.txt"
if diff -q "$D/g1.txt" "$D/g2.txt" >/dev/null; then echo "ok  permissions (tables, columns, functions) match the draft: $(tr '\n' ';' < "$D/g1.txt")"; else echo "DIFF permissions"; diff "$D/g1.txt" "$D/g2.txt" || true; exit 1; fi
echo "BASELINE VERIFIED"
