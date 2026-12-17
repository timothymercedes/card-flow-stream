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
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role; GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
CREATE TYPE public.app_role AS ENUM ('owner','admin','moderator','support','seller');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin');
CREATE TABLE public.orders(id uuid DEFAULT gen_random_uuid(), amount numeric, tax_cents integer, payment_status text, paid_at timestamptz, ship_state text, ship_country text);
INSERT INTO orders(amount,tax_cents,payment_status,paid_at,ship_state,ship_country) VALUES
 (600,53,'paid',now(),'NY','US'),(250,22,'paid',now()-interval '2 months','New York','US'),(90,0,'paid',now()-interval '13 months','NY','US'),
 (500,0,'refunded',now(),'NY','US'),(40,0,'paid',now(),'TX','US'),(999,0,'paid',now(),'ON','CA');
CREATE TABLE before_orders AS SELECT * FROM orders;
SQL
$P -f "$HERE/schema.sql"
$P <<'SQL'
DO $$ DECLARE d jsonb; n int; r record;
BEGIN
 IF (SELECT count(*) FROM tax_state_register) <> 56 OR EXISTS(SELECT 1 FROM tax_state_register WHERE status <> 'unknown') THEN RAISE EXCEPTION 'seed'; END IF;
 -- 1 unknown blocks, even when the provider says $0
 d := tax_checkout_decision('NY', false, 0, 'o1', 'live'); IF d->>'action' <> 'block' OR d->>'reason' <> 'unknown_obligation' THEN RAISE EXCEPTION 'unknown must block: %', d; END IF;
 d := tax_checkout_decision('ZZ', true, 10, 'o1', 'live'); IF d->>'action' <> 'block' THEN RAISE EXCEPTION 'unlisted must block'; END IF;
 -- 2 only the Owner changes the register
 PERFORM set_config('test.uid','00000000-0000-4000-8000-00000000000b',false);
 BEGIN PERFORM owner_tax_register_set('NY','{"status":"no_obligation","reason":"admin tried this change"}'); RAISE EXCEPTION 'admin changed the register'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid','',false);
 BEGIN PERFORM owner_tax_register_set('NY','{"status":"registered"}'); RAISE EXCEPTION 'signed-out changed the register'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid','00000000-0000-4000-8000-00000000000a',false);
 -- 3 a status that lets sales through or blocks them needs a written reason; registered needs its date
 BEGIN PERFORM owner_tax_register_set('TX','{"status":"no_obligation"}'); RAISE EXCEPTION 'no reason accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM owner_tax_register_set('NY','{"status":"registered"}'); RAISE EXCEPTION 'registered without date accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM owner_tax_register_set('NY','{"status":"exempt"}'); RAISE EXCEPTION 'invented status accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM owner_tax_register_set('NY','{"code":"XX"}'); RAISE EXCEPTION 'unknown field accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Unknown field%' THEN RAISE; END IF; END;
 PERFORM owner_tax_register_set('ny','{"status":"registered","registered_on":"2026-12-01","stripe_registration_id":"taxreg_test","filing_frequency":"quarterly","next_filing_due":"2027-01-20"}');
 PERFORM owner_tax_register_set('TX','{"status":"no_obligation","reason":"Below the economic nexus threshold; reviewed with accountant","nexus_sales_cents":10000,"nexus_transactions":200}');
 PERFORM owner_tax_register_set('CA','{"status":"registration_required","reason":"Threshold passed; registration in progress"}');
 PERFORM owner_tax_register_set('OR','{"status":"no_sales_tax","reason":"No state sales tax (accountant confirmed)"}');
 IF (SELECT count(*) FROM tax_state_register_history) <> 4 THEN RAISE EXCEPTION 'history'; END IF;
 BEGIN DELETE FROM tax_state_register_history; RAISE EXCEPTION 'history deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Tax register history%' THEN RAISE; END IF; END;
 -- 4 the payment rule
 d := tax_checkout_decision('NY', true, 131, 'o2', 'live');  IF d->>'action' <> 'collect' THEN RAISE EXCEPTION 'registered collects: %', d; END IF;
 d := tax_checkout_decision('NY', false, 0, 'o3', 'live');   IF d->>'reason' <> 'registered_but_provider_not_collecting' THEN RAISE EXCEPTION 'mismatch must block: %', d; END IF;
 d := tax_checkout_decision('CA', true, 80, 'o4', 'live');   IF d->>'action' <> 'block' OR d->>'reason' <> 'registration_required' THEN RAISE EXCEPTION 'required must block: %', d; END IF;
 d := tax_checkout_decision('TX', false, 0, 'o5', 'live');   IF d->>'action' <> 'allow_no_tax' OR d->>'reason' NOT LIKE 'no_obligation: Below%' THEN RAISE EXCEPTION 'no obligation allows with reason: %', d; END IF;
 d := tax_checkout_decision('TX', true, 66, 'o6', 'live');   IF d->>'reason' <> 'register_and_provider_disagree' THEN RAISE EXCEPTION 'disagreement must block: %', d; END IF;
 d := tax_checkout_decision('OR', false, 0, 'o7', 'sandbox'); IF d->>'action' <> 'allow_no_tax' THEN RAISE EXCEPTION 'no sales tax allows: %', d; END IF;
 d := tax_checkout_decision('TX', NULL, NULL, 'o8', 'live'); IF d->>'reason' <> 'calculation_failed' THEN RAISE EXCEPTION 'failed calc must block: %', d; END IF;
 d := tax_checkout_decision('TX', false, 0, 'preview', 'live', false);
 -- 5 every allow-without-tax and block is recorded with its reason; collect and previews are not
 SELECT count(*) INTO n FROM tax_checkout_decisions; IF n <> 8 THEN RAISE EXCEPTION 'decision log has % rows', n; END IF;
 IF NOT EXISTS(SELECT 1 FROM tax_checkout_decisions WHERE order_ref='o5' AND action='allow_no_tax' AND reason LIKE 'no_obligation:%' AND environment='live') THEN RAISE EXCEPTION 'reason not recorded'; END IF;
 -- 6 nexus: NY 12-month paid sales $850 in 2 payments (older, refunded and foreign orders excluded); TX $40 of a $100 threshold
 SELECT * INTO r FROM owner_tax_nexus_progress() WHERE code='NY'; IF r.sales_cents <> 85000 OR r.transactions <> 2 OR r.tax_collected_cents <> 75 OR r.alert <> 'none' THEN RAISE EXCEPTION 'NY progress %', r; END IF;
 SELECT * INTO r FROM owner_tax_nexus_progress() WHERE code='TX'; IF r.sales_cents <> 4000 OR r.pct_of_threshold <> 40 OR r.alert <> 'none' THEN RAISE EXCEPTION 'TX progress %', r; END IF;
 INSERT INTO orders(amount,tax_cents,payment_status,paid_at,ship_state,ship_country) VALUES (45,0,'paid',now(),'tx','US');
 SELECT * INTO r FROM owner_tax_nexus_progress() WHERE code='TX'; IF r.alert <> 'approaching' THEN RAISE EXCEPTION 'TX should be approaching: %', r; END IF;
 INSERT INTO orders(amount,tax_cents,payment_status,paid_at,ship_state,ship_country) VALUES (20,0,'paid',now(),'Texas','US');
 SELECT * INTO r FROM owner_tax_nexus_progress() WHERE code='TX'; IF r.alert <> 'reached' THEN RAISE EXCEPTION 'TX should be reached: %', r; END IF;
 SELECT * INTO r FROM owner_tax_nexus_progress() WHERE code='FL'; IF r.alert <> 'threshold_not_set' THEN RAISE EXCEPTION 'FL %', r; END IF;
 PERFORM set_config('test.uid','00000000-0000-4000-8000-00000000000b',false);
 BEGIN PERFORM * FROM owner_tax_nexus_progress(); RAISE EXCEPTION 'admin read tax figures'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner%' THEN RAISE; END IF; END;
 -- 7 permissions
 IF has_function_privilege('authenticated','tax_checkout_decision(text,boolean,integer,text,text,boolean)','execute') OR has_function_privilege('anon','owner_tax_register_set(text,jsonb)','execute')
   OR has_table_privilege('anon','tax_state_register','select') OR has_table_privilege('authenticated','tax_state_register','update') OR has_table_privilege('authenticated','tax_checkout_decisions','insert') THEN RAISE EXCEPTION 'permissions too wide'; END IF;
 RAISE NOTICE 'PASS rules: seed, unknown blocks, owner-only changes, reasons required, history locked, payment rule (7 cases), decision log, nexus alerts, permissions';
END $$;
-- 8 row-level security as real roles
SET ROLE authenticated; SET test.uid='00000000-0000-4000-8000-00000000000b';
DO $$ BEGIN IF (SELECT count(*) FROM tax_state_register) <> 0 OR (SELECT count(*) FROM tax_checkout_decisions) <> 0 THEN RAISE EXCEPTION 'admin can read the register'; END IF; END $$;
SET test.uid='00000000-0000-4000-8000-00000000000a';
DO $$ BEGIN IF (SELECT count(*) FROM tax_state_register) <> 56 OR (SELECT count(*) FROM tax_state_register_history) <> 4 THEN RAISE EXCEPTION 'owner cannot read'; END IF;
 BEGIN UPDATE tax_state_register SET status='registered'; RAISE EXCEPTION 'direct write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RAISE NOTICE 'PASS access: admin sees nothing, Owner reads, nobody writes directly'; END $$;
RESET ROLE;
-- 9 existing orders untouched
DO $$ BEGIN IF EXISTS((SELECT * FROM before_orders) EXCEPT (SELECT * FROM orders)) THEN RAISE EXCEPTION 'existing orders changed'; END IF; RAISE NOTICE 'PASS existing orders unchanged'; END $$;
SQL
$P -f "$HERE/rollback.sql"
$P <<'SQL'
DO $$ BEGIN IF (SELECT count(*) FROM tax_state_register_history) <> 4 OR (SELECT count(*) FROM tax_checkout_decisions) <> 8 OR to_regprocedure('public.owner_tax_nexus_progress()') IS NOT NULL THEN RAISE EXCEPTION 'rollback'; END IF;
 RAISE NOTICE 'PASS rollback: functions removed, every record kept'; RAISE NOTICE 'ALL PASS'; END $$;
SQL
