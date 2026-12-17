set -euo pipefail
export PATH=/nix/store/g34jfcy2rxdyiikz77hvcl8a9z4bnvj2-postgresql-17.12/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
CREATE TYPE public.app_role AS ENUM ('owner','admin');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin');
SQL
$P -f "$HERE/apply.sql"
$P <<'SQL'
DO $$ BEGIN
 IF buyer_fee_label() <> 'card_processing' THEN RAISE EXCEPTION 'default'; END IF;
 PERFORM set_config('test.uid','00000000-0000-4000-8000-00000000000b',false);
 BEGIN PERFORM owner_set_buyer_fee_label('buyer_platform_fee','Stripe and counsel confirmed in writing'); RAISE EXCEPTION 'admin changed it'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid','00000000-0000-4000-8000-00000000000a',false);
 BEGIN PERFORM owner_set_buyer_fee_label('buyer_platform_fee',''); RAISE EXCEPTION 'no compliance record accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Record who confirmed%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_set_buyer_fee_label('service_fee','x'); RAISE EXCEPTION 'invented name accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Unknown fee name%' THEN RAISE; END IF; END;
 BEGIN UPDATE buyer_fee_label_settings SET label='buyer_platform_fee', compliance_confirmed_at=NULL; RAISE EXCEPTION 'constraint missing'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF buyer_fee_label() <> 'card_processing' THEN RAISE EXCEPTION 'changed by a refused call'; END IF;
 PERFORM owner_set_buyer_fee_label('buyer_platform_fee','Confirmed by Stripe support and counsel, 2027-01-05');
 IF buyer_fee_label() <> 'buyer_platform_fee' THEN RAISE EXCEPTION 'not switched'; END IF;
 PERFORM owner_set_buyer_fee_label('card_processing', NULL);
 IF buyer_fee_label() <> 'card_processing' OR (SELECT count(*) FROM buyer_fee_label_history) <> 2 THEN RAISE EXCEPTION 'switch back / history'; END IF;
 IF has_function_privilege('anon','owner_set_buyer_fee_label(text,text)','execute') OR NOT has_function_privilege('anon','buyer_fee_label()','execute') OR has_table_privilege('anon','buyer_fee_label_settings','select') OR has_table_privilege('authenticated','buyer_fee_label_settings','update') THEN RAISE EXCEPTION 'permissions'; END IF;
END $$;
SET ROLE authenticated; SET test.uid='00000000-0000-4000-8000-00000000000b';
DO $$ BEGIN IF (SELECT count(*) FROM buyer_fee_label_settings) <> 0 OR buyer_fee_label() <> 'card_processing' THEN RAISE EXCEPTION 'admin read'; END IF; END $$;
SET ROLE anon; SET test.uid='';
DO $$ BEGIN IF buyer_fee_label() <> 'card_processing' THEN RAISE EXCEPTION 'guest read'; END IF; END $$;
RESET ROLE;
SQL
$P -f "$HERE/rollback.sql"
$P -c "DO \$\$ BEGIN IF buyer_fee_label() <> 'card_processing' OR (SELECT count(*) FROM buyer_fee_label_history) <> 2 THEN RAISE EXCEPTION 'rollback'; END IF; RAISE NOTICE 'ALL PASS: default name, Owner only, compliance record required, invented names refused, switch and switch back with history, guests read only the name, rollback keeps records'; END \$\$;"
