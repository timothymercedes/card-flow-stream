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
CREATE TABLE public.platform_revenue(id int, amount_cents bigint); INSERT INTO platform_revenue VALUES (1, 500);
CREATE TABLE public.orders(id int, tax_cents int, seller_payout_amount numeric); INSERT INTO orders VALUES (1, 131, 8.91);
CREATE TABLE public.founder_ledger(id int, amount_cents bigint); INSERT INTO founder_ledger VALUES (1, 77);
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin');
SQL
$P -f "$HERE/apply.sql"
FP="SELECT md5((SELECT string_agg(id||':'||amount_cents, ',' ORDER BY id) FROM platform_revenue) || (SELECT string_agg(id||':'||tax_cents||':'||seller_payout_amount, ',' ORDER BY id) FROM orders) || (SELECT string_agg(id||':'||amount_cents, ',' ORDER BY id) FROM founder_ledger))"
BEFORE=$($P -Atc "$FP")
$P <<'SQL'
DO $$ DECLARE p jsonb; a boolean; l bigint; o uuid := '00000000-0000-4000-8000-00000000000a'; ad uuid := '00000000-0000-4000-8000-00000000000b'; rq uuid := '11111111-1111-4111-8111-111111111111';
BEGIN
 -- 1. One combined Smart Checkout payment: three items, one payment, one processing line (2.9% of $60 + $0.30 once = $2.04).
 a := processing_reserve_record('live','collected',204,'pi_combined_1', NULL,'pi_combined_1'); IF NOT a THEN RAISE EXCEPTION 'first collection refused'; END IF;
 -- 2. A retry (webhook redelivered, second item of the same payment) adds nothing.
 IF processing_reserve_record('live','collected',204,'pi_combined_1') OR processing_reserve_record('live','collected',999,'pi_combined_1') THEN RAISE EXCEPTION 'duplicate processing charge recorded'; END IF;
 -- 3. Stripe's real deduction for that payment, once.
 IF NOT processing_reserve_record('live','expense',-204,'txn_1', NULL,'pi_combined_1','ch_1','txn_1') OR processing_reserve_record('live','expense',-204,'txn_1') THEN RAISE EXCEPTION 'expense once'; END IF;
 -- 4. Signs are enforced: a collection cannot be negative, an expense cannot be positive, zero is refused.
 BEGIN PERFORM processing_reserve_record('live','collected',-5,'bad1'); RAISE EXCEPTION 'negative collection'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM processing_reserve_record('live','expense',5,'bad2'); RAISE EXCEPTION 'positive expense'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM processing_reserve_record('live','collected',0,'bad3'); RAISE EXCEPTION 'zero'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM processing_reserve_record('staging','collected',5,'bad4'); RAISE EXCEPTION 'unknown environment'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- 5. The payment step can never add funding or adjustments.
 BEGIN PERFORM processing_reserve_record('live','funding',5000,'x'); RAISE EXCEPTION 'server funded'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can add%' THEN RAISE; END IF; END;
 -- 6. A second payment where Stripe took more than was collected (shortfall), still pending at Stripe; plus a refund.
 PERFORM processing_reserve_record('live','collected',59,'pi_2', NULL,'pi_2', NULL, NULL, now() + interval '2 days');
 PERFORM processing_reserve_record('live','expense',-89,'txn_2');
 PERFORM processing_reserve_record('live','refund',-59,'re_2');
 -- 7. Test payments are kept apart from real ones.
 PERFORM processing_reserve_record('sandbox','collected',1000,'pi_test');
 -- 8. Only the Owner sees the position, funds or adjusts.
 PERFORM set_config('test.uid', ad::text, false);
 BEGIN PERFORM owner_processing_reserve_position('live'); RAISE EXCEPTION 'admin saw it'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can see%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_processing_reserve_fund('live',5000,'Top up from company revenue', rq); RAISE EXCEPTION 'admin funded'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can fund%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_processing_reserve_adjust('live',-1,'Correction of a line', rq); RAISE EXCEPTION 'admin adjusted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can adjust%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', o::text, false);
 p := owner_processing_reserve_position('live');
 IF p <> jsonb_build_object('environment','live','collected_cents',263,'processing_expenses_cents',293,'refunds_cents',-59,'adjustments_cents',0,'owner_funding_cents',0,'pending_cents',59,'available_cents',-148,'balance_cents',-89,'surplus_cents',0,'shortfall_cents',89,'lines',5) THEN RAISE EXCEPTION 'position before funding: %', p; END IF;
 -- 9. Owner funding needs a reason and an amount; the same request twice funds once.
 BEGIN PERFORM owner_processing_reserve_fund('live',5000,'short', rq); RAISE EXCEPTION 'no reason'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Write the reason%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_processing_reserve_fund('live',0,'Top up from company revenue', rq); RAISE EXCEPTION 'zero funding'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Funding must be%' THEN RAISE; END IF; END;
 l := owner_processing_reserve_fund('live',5000,'Top up from company revenue', rq); IF l IS NULL THEN RAISE EXCEPTION 'funding'; END IF;
 IF owner_processing_reserve_fund('live',5000,'Top up from company revenue', rq) IS NOT NULL THEN RAISE EXCEPTION 'funded twice'; END IF;
 PERFORM owner_processing_reserve_adjust('live',-11,'Stripe fee correction for txn_2', '22222222-2222-4222-8222-222222222222');
 p := owner_processing_reserve_position('live');
 IF (p->>'balance_cents')::int <> 4900 OR (p->>'surplus_cents')::int <> 4900 OR (p->>'shortfall_cents')::int <> 0 OR (p->>'owner_funding_cents')::int <> 5000 OR (p->>'adjustments_cents')::int <> -11 OR (p->>'available_cents')::int <> 4841 THEN RAISE EXCEPTION 'position after funding: %', p; END IF;
 -- the balance always equals collected - expenses + refunds + adjustments + funding
 IF (p->>'balance_cents')::int <> (p->>'collected_cents')::int - (p->>'processing_expenses_cents')::int + (p->>'refunds_cents')::int + (p->>'adjustments_cents')::int + (p->>'owner_funding_cents')::int THEN RAISE EXCEPTION 'identity'; END IF;
 IF (owner_processing_reserve_position('sandbox')->>'balance_cents')::int <> 1000 THEN RAISE EXCEPTION 'test money mixed with real'; END IF;
 -- 10. Permanent history: no change, no removal, even for the database owner.
 BEGIN UPDATE processing_reserve_ledger SET amount_cents = 1; RAISE EXCEPTION 'edited'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The Processing Reserve history is permanent%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM processing_reserve_ledger; RAISE EXCEPTION 'deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The Processing Reserve history is permanent%' THEN RAISE; END IF; END;
 BEGIN TRUNCATE processing_reserve_ledger; RAISE EXCEPTION 'emptied'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The Processing Reserve history is permanent%' THEN RAISE; END IF; END;
 -- 11. Permissions.
 IF has_function_privilege('authenticated','processing_reserve_record(text,text,bigint,text,uuid,text,text,text,timestamptz,text)','execute') OR has_function_privilege('anon','owner_processing_reserve_position(text)','execute')
    OR has_table_privilege('authenticated','processing_reserve_ledger','insert') OR has_table_privilege('anon','processing_reserve_ledger','select') OR has_table_privilege('service_role','processing_reserve_ledger','update') THEN RAISE EXCEPTION 'permissions'; END IF;
END $$;
SET ROLE authenticated; SET test.uid='00000000-0000-4000-8000-00000000000b';
DO $$ BEGIN IF (SELECT count(*) FROM processing_reserve_ledger) <> 0 THEN RAISE EXCEPTION 'admin read lines'; END IF; END $$;
SET test.uid='00000000-0000-4000-8000-00000000000a';
DO $$ BEGIN IF (SELECT count(*) FROM processing_reserve_ledger) <> 8 THEN RAISE EXCEPTION 'owner cannot read lines'; END IF; END $$;
RESET ROLE;
SQL
# 12. Two simultaneous deliveries of the same payment: exactly one line.
for i in 1 2 3 4 5 6; do $P -Atc "SELECT processing_reserve_record('live','collected',300,'pi_race')" & done > "$D/race" ; wait
[ "$(grep -c '^t$' "$D/race")" = 1 ] || { echo "race: more than one line"; exit 1; }
# 13. Company revenue, seller funds, sales tax and Founder commissions were not touched.
[ "$($P -Atc "$FP")" = "$BEFORE" ] || { echo "other accounts changed"; exit 1; }
# 14. Switch-off keeps every line; the rehearsal-only removal refuses while lines exist.
$P -f "$HERE/recovery.sql"
$P <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM processing_reserve_ledger) <> 9 OR has_function_privilege('service_role','processing_reserve_record(text,text,bigint,text,uuid,text,text,text,timestamptz,text)','execute') OR has_function_privilege('authenticated','owner_processing_reserve_fund(text,bigint,text,uuid)','execute') OR NOT has_function_privilege('authenticated','owner_processing_reserve_position(text)','execute') THEN RAISE EXCEPTION 'recovery'; END IF;
END $$;
SQL
if $P -f "$HERE/rollback.sql" >/dev/null 2>&1; then echo "rollback removed records"; exit 1; fi
$P -c "DO \$\$ BEGIN IF (SELECT count(*) FROM processing_reserve_ledger) <> 9 THEN RAISE EXCEPTION 'records lost'; END IF; RAISE NOTICE 'ALL PASS (14 checks): one line per combined payment, retries and six simultaneous deliveries add nothing, signs enforced, payment step cannot fund, shortfall/surplus/pending/available add up, test money apart, Owner only, reasons required, funding once per request, history permanent, other accounts untouched, switch-off keeps records'; END \$\$;"
