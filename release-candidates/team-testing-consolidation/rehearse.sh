#!/usr/bin/env bash
# Rehearses the Team Testing database changes (their real files, in their order) on a throwaway database that starts
# from the same structure as this draft. Touches nothing but its own temporary folder.
set -uo pipefail
S=/tmp/cross-project/project-welcome-workshop-1aa8e28a87a94c25aaa111d148703926/drizzle/migrations
OUT=/tmp/consol/out
PGBIN=$(ls -d /nix/store/*-postgresql-1*/bin 2>/dev/null | head -1 || true); [ -z "$PGBIN" ] || export PATH="$PGBIN:$PATH"
if [ -z "${PLATFORM_SQL:-}" ]; then
  rm -rf $OUT; mkdir -p $OUT
  W=$(mktemp -d); mkdir "$W/m"; cp $S/*.sql "$W/m/"; cp "$0" "$W/r.sh"
  pg_dump -s --no-owner -n auth -n storage -d "$DATABASE_URL" 2>/dev/null | grep -v '^\\' | grep -v 'sandbox_exec' > "$W/platform.sql"
  chown -R 1000:1000 "$W" $OUT; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env -u DATABASE_URL -u SUPABASE_DB_URL -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGDATABASE -u PGSSLMODE -u PGSERVICE -u PGSERVICEFILE -u PGPASSFILE \
    HOME="$W" PLATFORM_SQL="$W/platform.sql" MIG="$W/m" bash "$W/r.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P() { psql -h "$D" -U postgres -d postgres -X -q "$@"; }
P -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE authenticator NOINHERIT LOGIN;
CREATE ROLE supabase_admin SUPERUSER; CREATE ROLE supabase_auth_admin NOLOGIN; CREATE ROLE supabase_storage_admin NOLOGIN; CREATE ROLE dashboard_user NOLOGIN;
GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA extensions; GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
CREATE PUBLICATION supabase_realtime;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
SQL
P -f "$PLATFORM_SQL" >"$D/platform.log" 2>&1 || true
inv() { P -At <<'SQL'
select 'table '||tablename from pg_tables where schemaname='public'
union all select 'column '||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(md5(column_default),'-') from information_schema.columns where table_schema='public'
union all select 'function '||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid=pronamespace where nspname='public' and p.prokind in ('f','p') and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
union all select 'trigger '||c.relname||'.'||tgname||' '||md5(pg_get_triggerdef(t.oid))||' '||tgenabled::text from pg_trigger t join pg_class c on c.oid=tgrelid join pg_namespace n on n.oid=relnamespace where nspname in ('public','auth','storage') and not tgisinternal
union all select 'policy '||schemaname||'.'||tablename||'.'||policyname||' '||md5(coalesce(qual,'')||'|'||coalesce(with_check,'')||'|'||cmd||'|'||permissive||'|'||roles::text) from pg_policies where schemaname in ('public','storage')
union all select 'index '||indexname||' '||md5(indexdef) from pg_indexes where schemaname='public'
union all select 'view '||viewname||' '||md5(definition) from pg_views where schemaname='public'
union all select 'enum '||t.typname||'.'||e.enumlabel from pg_enum e join pg_type t on t.oid=enumtypid join pg_namespace n on n.oid=typnamespace where nspname='public'
union all select 'constraint '||c.relname||'.'||conname||' '||md5(pg_get_constraintdef(k.oid)) from pg_constraint k join pg_class c on c.oid=conrelid join pg_namespace n on n.oid=relnamespace where nspname='public'
union all select 'livetable '||tablename from pg_publication_tables where pubname='supabase_realtime'
union all select 'bucket '||id||' public='||public from storage.buckets
union all select 'tablegrant '||c.relname||' '||r.rolname||' '||string_agg(a.privilege_type, ',' order by a.privilege_type) from pg_class c join pg_namespace ns on ns.oid=c.relnamespace cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee where ns.nspname='public' and c.relkind in ('r','v') and r.rolname in ('anon','authenticated') group by c.relname,r.rolname
union all select 'fngrant '||p.proname||'('||pg_get_function_identity_arguments(p.oid)||') '||coalesce(r.rolname,'PUBLIC') from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a left join pg_roles r on r.oid=a.grantee where ns.nspname='public' and (a.grantee=0 or r.rolname in ('anon','authenticated'))
order by 1
SQL
}
for f in $(ls "$MIG" | sort); do
  n=${f%%_*}
  if [ "$n" = "0012" ]; then inv > /tmp/consol/out/before.txt; echo "--- baseline ready: $(wc -l < /tmp/consol/out/before.txt) objects"; fi
  if P -v ON_ERROR_STOP=1 -1 -f "$MIG/$f" >"$D/out.log" 2>&1; then echo "applied  $f"; else echo "FAILED   $f"; grep -m2 -A3 "ERROR" "$D/out.log" | cut -c1-400; [ "$n" -lt 12 ] && exit 1; fi
done
inv > /tmp/consol/out/after.txt
pg_dump -s --no-owner -n public -h "$D" -U postgres -d postgres 2>/dev/null | grep -v '^\\' > /tmp/consol/out/after-schema.sql
echo "REHEARSAL DONE: $(wc -l < /tmp/consol/out/after.txt) objects after"
