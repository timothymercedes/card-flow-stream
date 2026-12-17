#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database.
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
N=0; ok() { N=$((N+1)); echo "ok $N - $1"; }
$P <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO authenticated, anon, service_role;
CREATE TYPE public.app_role AS ENUM ('owner','admin');
CREATE TYPE public.dispute_lifecycle AS ENUM ('opened','evidence_pending','under_review','escalated','resolved_refund','resolved_rebook','resolved_partial','rejected','closed');
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
CREATE TABLE public.listings(id uuid PRIMARY KEY, channel text NOT NULL DEFAULT 'marketplace');
CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, listing_id uuid, stream_id uuid, amount numeric NOT NULL, shipping_amount numeric NOT NULL DEFAULT 0,
  refunded_amount numeric, refunded_at timestamptz, status text NOT NULL DEFAULT 'delivered', payment_status text NOT NULL DEFAULT 'paid', paid_at timestamptz, delivered_at timestamptz,
  company_retail boolean NOT NULL DEFAULT false, is_giveaway boolean NOT NULL DEFAULT false, tax_cents int NOT NULL DEFAULT 0, commission_amount numeric);
CREATE TABLE public.disputes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, lifecycle_status public.dispute_lifecycle NOT NULL DEFAULT 'opened');
-- The weekly record that must stay exactly as it is (historical fees).
CREATE TABLE public.seller_commission_allocations(order_id uuid PRIMARY KEY, seller_id uuid, commission_cents bigint, status text);
INSERT INTO seller_commission_allocations VALUES ('aaaaaaaa-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',2500,'confirmed');
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin');
INSERT INTO listings VALUES ('bbbbbbbb-0000-4000-8000-000000000001','marketplace'),('bbbbbbbb-0000-4000-8000-000000000002','bazaar'),('bbbbbbbb-0000-4000-8000-000000000003','pb_store');
SQL
$P -f "$HERE/apply.sql"
FP="SELECT md5((SELECT string_agg(order_id||':'||commission_cents||':'||status, ',' ORDER BY order_id) FROM seller_commission_allocations) || (SELECT coalesce(string_agg(id||':'||amount||':'||coalesce(commission_amount::text,'-'), ',' ORDER BY id),'') FROM orders))"
$P <<'SQL'
DO $$ DECLARE r record; BEGIN
 -- 1. Tier boundaries, exactly as the Owner wrote them.
 FOR r IN SELECT * FROM (VALUES (0::bigint,'standard',800),(999999,'standard',800),(1000000,'bronze',700),(1999999,'bronze',700),(2000000,'silver',600),(3499999,'silver',600),
   (3500000,'gold',500),(4999999,'gold',500),(5000000,'platinum',400),(7499999,'platinum',400),(7500000,'diamond',300),(99999999999,'diamond',300),(-5,'standard',800)) v(c,t,b) LOOP
   IF (SELECT tier_name FROM seller_tier_for(r.c)) <> r.t OR (SELECT tier_rate_bps FROM seller_tier_for(r.c)) <> r.b THEN RAISE EXCEPTION 'tier boundary % -> %', r.c, r.t; END IF;
 END LOOP;
 -- 2. Months are Eastern Time calendar months, in winter and in summer.
 IF seller_fee_month_start('2027-01-01 04:59:59+00') <> '2026-12-01 05:00:00+00' OR seller_fee_month_start('2027-01-01 05:00:00+00') <> '2027-01-01 05:00:00+00'
    OR seller_fee_month_start('2027-07-01 03:59:59+00') <> '2027-06-01 04:00:00+00' OR seller_fee_month_start('2027-07-15 12:00:00+00') <> '2027-07-01 04:00:00+00' THEN RAISE EXCEPTION 'month start'; END IF;
END $$;
SQL
ok "tier boundaries"; ok "Eastern months, winter and summer"
$P <<'SQL'
-- Seller 1, November 2026 (Eastern): what counts and what does not.
INSERT INTO orders(id, seller_id, listing_id, stream_id, amount, shipping_amount, refunded_amount, refunded_at, status, payment_status, delivered_at, company_retail, is_giveaway) VALUES
 ('cccccccc-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 6005.00, 5.00, NULL, NULL,'delivered','paid','2026-11-10 15:00+00',false,false), -- Marketplace: 6000 counts, shipping 5 does not
 ('cccccccc-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',NULL,'dddddddd-0000-4000-8000-000000000001', 4000.00, 0, NULL, NULL,'delivered','paid','2026-11-30 23:00-05',false,false), -- Live: 4000 counts, last hour of the month
 ('cccccccc-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 900.00, 0, 900.00,'2026-11-20 00:00+00','refunded','refunded','2026-11-12 15:00+00',false,false), -- refunded
 ('cccccccc-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 800.00, 0, NULL, NULL,'cancelled','paid','2026-11-12 15:00+00',false,false), -- cancelled
 ('cccccccc-0000-4000-8000-000000000005','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 700.00, 0, NULL, NULL,'delivered','paid','2026-11-12 15:00+00',false,false), -- open dispute
 ('cccccccc-0000-4000-8000-000000000006','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000002',NULL, 600.00, 0, NULL, NULL,'delivered','paid','2026-11-12 15:00+00',false,false), -- PB Bazaar
 ('cccccccc-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 500.00, 0, NULL, NULL,'delivered','paid','2026-11-12 15:00+00',true,false),  -- company retail
 ('cccccccc-0000-4000-8000-000000000008','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 400.00, 0, NULL, NULL,'delivered','paid','2026-11-12 15:00+00',false,true),  -- giveaway
 ('cccccccc-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 300.00, 0, NULL, NULL,'shipped','paid',NULL,false,false),                   -- paid, not delivered
 ('cccccccc-0000-4000-8000-00000000000a','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 200.00, 0, NULL, NULL,'delivered','pending','2026-11-12 15:00+00',false,false), -- never paid
 ('cccccccc-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 100.00, 0, NULL, NULL,'delivered','paid','2026-12-01 00:00-05',false,false), -- first second of December
 ('cccccccc-0000-4000-8000-00000000000c','00000000-0000-4000-8000-000000000001','bbbbbbbb-0000-4000-8000-000000000001',NULL, 50.00, 0, 20.00, NULL,'delivered','paid','2026-11-15 15:00+00',false,false),  -- partial refund: 30 counts
 ('cccccccc-0000-4000-8000-00000000000d','00000000-0000-4000-8000-000000000002','bbbbbbbb-0000-4000-8000-000000000001',NULL, 9999.99, 0, NULL, NULL,'delivered','paid','2026-11-10 15:00+00',false,false); -- another seller, one cent short
INSERT INTO disputes(order_id, lifecycle_status) VALUES ('cccccccc-0000-4000-8000-000000000005','under_review'), ('cccccccc-0000-4000-8000-000000000001','closed');
DO $$ DECLARE s1 uuid := '00000000-0000-4000-8000-000000000001'; s2 uuid := '00000000-0000-4000-8000-000000000002'; s3 uuid := '00000000-0000-4000-8000-000000000003'; q jsonb; a jsonb; b jsonb;
BEGIN
 -- 3. Marketplace and Live together; shipping, refunds, cancellations, disputes, company retail, giveaways, unpaid and undelivered left out.
 IF seller_month_eligible_cents(s1, '2026-11-01 04:00+00') <> 1003000 THEN RAISE EXCEPTION 'eligible sales %', seller_month_eligible_cents(s1, '2026-11-01 04:00+00'); END IF;
 IF seller_month_eligible_cents(s1, '2026-12-01 05:00+00') <> 10000 THEN RAISE EXCEPTION 'december'; END IF;
 -- 4. November decides December: $10,030 -> Bronze 7%; $9,999.99 stays Standard 8%; a new seller starts Standard 8%.
 q := qualify_seller_month(s1, '2026-12-17 16:00+00');
 IF q->>'tier' <> 'bronze' OR (q->>'rate_bps')::int <> 700 OR (q->>'eligible_cents')::bigint <> 1003000 OR (q->>'month_start')::timestamptz <> '2026-12-01 05:00+00' OR (q->>'basis_month_start')::timestamptz <> '2026-11-01 04:00+00' THEN RAISE EXCEPTION 'december tier %', q; END IF;
 IF (qualify_seller_month(s2, '2026-12-17 16:00+00')->>'rate_bps')::int <> 800 OR qualify_seller_month(s3, '2026-12-17 16:00+00')->>'tier' <> 'standard' THEN RAISE EXCEPTION 'standard'; END IF;
 -- 5. The month's rate is set once: a later refund of a November order does not change December, and asking again adds nothing.
 UPDATE orders SET refunded_at = now(), status = 'refunded' WHERE id = 'cccccccc-0000-4000-8000-000000000001';
 IF qualify_seller_month(s1, '2026-12-20 16:00+00') <> q OR (SELECT count(*) FROM seller_tier_qualifications WHERE seller_id = s1) <> 1 THEN RAISE EXCEPTION 'requalified'; END IF;
 -- ...but January is judged on December alone ($100 delivered): back to Standard 8%. Performance resets every month.
 IF qualify_seller_month(s1, '2027-01-05 16:00+00')->>'tier' <> 'standard' THEN RAISE EXCEPTION 'january'; END IF;
 -- 6. Fee for an order: the month's rate on the merchandise, whole cents.
 a := allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000001', s1, 12345, '2026-12-17 16:00+00');
 IF (a->>'commission_cents')::int <> 864 OR (a->>'rate_bps')::int <> 700 OR a->>'source' <> 'tier' OR a->>'tier' <> 'bronze' THEN RAISE EXCEPTION 'fee %', a; END IF;
 -- 7. A retry returns the same answer and adds no line; a different amount on an unpaid order is re-priced at the same rate.
 IF allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000001', s1, 12345, '2026-12-18 16:00+00') <> a THEN RAISE EXCEPTION 'retry'; END IF;
 b := allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000001', s1, 10000, '2027-01-05 16:00+00');
 IF (b->>'commission_cents')::int <> 700 OR (b->>'rate_bps')::int <> 700 OR (SELECT count(*) FROM seller_monthly_fee_allocations) <> 1 THEN RAISE EXCEPTION 'reprice %', b; END IF;
 -- 8. Once the order is paid, its fee never changes.
 INSERT INTO orders(id, seller_id, amount, payment_status, status) VALUES ('eeeeeeee-0000-4000-8000-000000000001', s1, 100, 'paid', 'paid');
 IF (allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000001', s1, 99999, '2026-12-19 16:00+00')->>'commission_cents')::int <> 700 THEN RAISE EXCEPTION 'paid order repriced'; END IF;
 -- 9. An order cannot be priced for another seller; a negative sale is refused.
 BEGIN PERFORM allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000001', s2, 100); RAISE EXCEPTION 'cross seller'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'This order belongs to another seller%' THEN RAISE; END IF; END;
 BEGIN PERFORM allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000002', s2, -1); RAISE EXCEPTION 'negative'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'sale must be non-negative%' THEN RAISE; END IF; END;
 -- 10. Standard seller pays 8%; zero-value order pays nothing.
 IF (allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000003', s2, 2000, '2026-12-17 16:00+00')->>'commission_cents')::int <> 160
    OR (allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000004', s2, 0, '2026-12-17 16:00+00')->>'commission_cents')::int <> 0 THEN RAISE EXCEPTION 'standard fee'; END IF;
END $$;
SQL
ok "eligible sales: Marketplace + Live, exclusions"; ok "previous month sets the tier; new seller Standard"; ok "tier set once per month; resets monthly"
ok "fee = month rate x merchandise"; ok "retry idempotent; unpaid re-price keeps the rate"; ok "paid order never re-priced"; ok "wrong seller and negative sale refused"; ok "Standard 8% and zero sale"
$P <<'SQL'
DO $$ DECLARE o uuid := '00000000-0000-4000-8000-00000000000a'; ad uuid := '00000000-0000-4000-8000-00000000000b'; s1 uuid := '00000000-0000-4000-8000-000000000001'; s3 uuid := '00000000-0000-4000-8000-000000000003';
  rq uuid := '11111111-1111-4111-8111-111111111111'; id uuid; r jsonb;
BEGIN
 -- 11. Personal agreements: Owner only, never on the Owner's own account, never above 8%, always with a reason.
 PERFORM set_config('test.uid', ad::text, false);
 BEGIN PERFORM owner_set_seller_custom_rate(s3, 400, '2026-12-01 05:00+00', NULL, 'Invitation agreement for a launch partner', rq); RAISE EXCEPTION 'admin set a rate'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can set%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', s3::text, false);
 BEGIN PERFORM owner_set_seller_custom_rate(s3, 0, now(), NULL, 'I would like to pay nothing please', rq); RAISE EXCEPTION 'seller set own rate'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can set%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', o::text, false);
 BEGIN PERFORM owner_set_seller_custom_rate(o, 100, now(), NULL, 'Owner account personal agreement', rq); RAISE EXCEPTION 'owner own account'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The Owner cannot set a personal rate on their own%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_set_seller_custom_rate(s3, 900, now(), NULL, 'Invitation agreement for a launch partner', rq); RAISE EXCEPTION 'above standard'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The rate must be between%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_set_seller_custom_rate(s3, 400, now(), NULL, 'short', rq); RAISE EXCEPTION 'no reason'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Write the reason for this agreement%' THEN RAISE; END IF; END;
 id := owner_set_seller_custom_rate(s3, 400, '2026-12-10 05:00+00', '2027-03-01 05:00+00', 'Invitation agreement for a launch partner', rq);
 IF owner_set_seller_custom_rate(s3, 400, '2026-12-10 05:00+00', '2027-03-01 05:00+00', 'Invitation agreement for a launch partner', rq) <> id OR (SELECT count(*) FROM seller_custom_rates) <> 1 THEN RAISE EXCEPTION 'agreement twice'; END IF;
 -- 12. The agreement applies only inside its dates; outside them the seller's tier applies.
 r := seller_selling_rate(s3, '2026-12-17 16:00+00');
 IF (r->>'rate_bps')::int <> 400 OR r->>'source' <> 'custom' OR (r->>'tier_rate_bps')::int <> 800 THEN RAISE EXCEPTION 'agreement rate %', r; END IF;
 IF (seller_selling_rate(s3, '2026-12-05 16:00+00')->>'rate_bps')::int <> 800 OR (seller_selling_rate(s3, '2027-03-02 16:00+00')->>'rate_bps')::int <> 800 THEN RAISE EXCEPTION 'agreement outside dates'; END IF;
 IF (allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-000000000005', s3, 10000, '2026-12-17 16:00+00')->>'commission_cents')::int <> 400 THEN RAISE EXCEPTION 'agreement fee'; END IF;
 -- 13. Ending an agreement keeps its record; the fee already charged stays; the next sale pays the tier rate.
 PERFORM set_config('test.uid', ad::text, false);
 BEGIN PERFORM owner_end_seller_custom_rate(id, 'Agreement ended by mutual decision'); RAISE EXCEPTION 'admin ended'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can end%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', o::text, false);
 IF NOT owner_end_seller_custom_rate(id, 'Agreement ended by mutual decision') OR owner_end_seller_custom_rate(id, 'Agreement ended by mutual decision') THEN RAISE EXCEPTION 'end once'; END IF;
 IF (seller_selling_rate(s3, '2026-12-20 16:00+00')->>'source') <> 'tier' OR (SELECT fee_cents FROM seller_monthly_fee_allocations WHERE order_id = 'eeeeeeee-0000-4000-8000-000000000005') <> 400
    OR (SELECT count(*) FROM seller_custom_rates WHERE revoked_at IS NOT NULL AND revoke_reason = 'Agreement ended by mutual decision') <> 1 THEN RAISE EXCEPTION 'after end'; END IF;
 -- 14. History is permanent, even for the database owner.
 BEGIN UPDATE seller_tier_qualifications SET rate_bps = 300; RAISE EXCEPTION 'edited'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM seller_tier_qualifications; RAISE EXCEPTION 'deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN TRUNCATE seller_tier_qualifications; RAISE EXCEPTION 'emptied'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN UPDATE seller_custom_rates SET rate_bps = 0; RAISE EXCEPTION 'agreement edited'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM seller_custom_rates; RAISE EXCEPTION 'agreement deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 -- 15. Permissions: browsers cannot price orders, set tiers or write any of the three tables.
 IF has_function_privilege('authenticated','allocate_seller_monthly_commission(uuid,uuid,bigint,timestamptz)','execute') OR has_function_privilege('anon','allocate_seller_monthly_commission(uuid,uuid,bigint,timestamptz)','execute')
    OR has_function_privilege('authenticated','qualify_seller_month(uuid,timestamptz)','execute') OR has_function_privilege('authenticated','seller_selling_rate(uuid,timestamptz)','execute')
    OR has_function_privilege('authenticated','seller_month_eligible_cents(uuid,timestamptz)','execute') OR has_function_privilege('anon','owner_set_seller_custom_rate(uuid,int,timestamptz,timestamptz,text,uuid)','execute')
    OR has_table_privilege('authenticated','seller_tier_qualifications','insert') OR has_table_privilege('authenticated','seller_custom_rates','update') OR has_table_privilege('authenticated','seller_monthly_fee_allocations','insert')
    OR has_table_privilege('anon','seller_tier_qualifications','select') OR has_table_privilege('anon','seller_custom_rates','select') OR has_table_privilege('anon','seller_monthly_fee_allocations','select') THEN RAISE EXCEPTION 'permissions'; END IF;
END $$;
-- 16. A seller reads only their own tier history, agreement and order fees; an Admin reads none; the Owner reads all.
SET ROLE authenticated; SET test.uid='00000000-0000-4000-8000-000000000003';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_qualifications) <> 2 OR (SELECT count(*) FROM seller_custom_rates) <> 1 OR (SELECT count(*) FROM seller_monthly_fee_allocations) <> 1 OR EXISTS (SELECT 1 FROM seller_tier_qualifications WHERE seller_id <> auth.uid()) THEN RAISE EXCEPTION 'seller own rows'; END IF; END $$;
SET test.uid='00000000-0000-4000-8000-00000000000b';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_qualifications) + (SELECT count(*) FROM seller_custom_rates) + (SELECT count(*) FROM seller_monthly_fee_allocations) <> 0 THEN RAISE EXCEPTION 'admin read rows'; END IF; END $$;
SET test.uid='00000000-0000-4000-8000-00000000000a';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_qualifications) <> 5 OR (SELECT count(*) FROM seller_monthly_fee_allocations) <> 4 THEN RAISE EXCEPTION 'owner rows % %', (SELECT count(*) FROM seller_tier_qualifications), (SELECT count(*) FROM seller_monthly_fee_allocations); END IF; END $$;
RESET ROLE;
SQL
ok "personal agreements: Owner only, not own account, capped at 8%, reason, once per request"; ok "agreement applies only inside its dates"; ok "ended agreement keeps records and past fees"
ok "history permanent"; ok "browser permissions"; ok "seller sees own, Admin none, Owner all"
# 17. Six simultaneous requests for the same order and the same new seller-month: one fee line, one tier line.
for i in 1 2 3 4 5 6; do $P -Atc "SELECT allocate_seller_monthly_commission('eeeeeeee-0000-4000-8000-0000000000aa','00000000-0000-4000-8000-000000000009',5000,'2026-12-17 16:00+00')->>'commission_cents'" & done > "$D/race"; wait
[ "$(sort -u "$D/race")" = 400 ] && [ "$($P -Atc "SELECT (SELECT count(*) FROM seller_monthly_fee_allocations WHERE order_id='eeeeeeee-0000-4000-8000-0000000000aa') || '/' || (SELECT count(*) FROM seller_tier_qualifications WHERE seller_id='00000000-0000-4000-8000-000000000009')")" = "1/1" ] || { echo "race failed"; cat "$D/race"; exit 1; }
ok "simultaneous requests: one fee line, one tier line"
# 18. Fees already charged under the weekly rule, and the orders themselves, are untouched by everything above
#     (the only order changes were the rehearsal's own refund in step 5 and insert in step 8, so compare the weekly record alone, then the full package effect).
[ "$($P -Atc "SELECT order_id||':'||commission_cents||':'||status FROM seller_commission_allocations")" = "aaaaaaaa-0000-4000-8000-000000000001:2500:confirmed" ] || { echo "weekly record changed"; exit 1; }
BEFORE=$($P -Atc "$FP"); $P -Atc "SELECT qualify_seller_month('00000000-0000-4000-8000-000000000002','2027-02-03 12:00+00'), allocate_seller_monthly_commission(gen_random_uuid(),'00000000-0000-4000-8000-000000000002',777,'2027-02-03 12:00+00')" >/dev/null
[ "$($P -Atc "$FP")" = "$BEFORE" ] || { echo "orders or weekly fees changed"; exit 1; }
ok "weekly fee history and orders untouched"
# 19. Switch-off keeps every record and closes the entry points; undo reopens them.
ROWS="SELECT (SELECT count(*) FROM seller_tier_qualifications)||'/'||(SELECT count(*) FROM seller_custom_rates)||'/'||(SELECT count(*) FROM seller_monthly_fee_allocations)"
R1=$($P -Atc "$ROWS"); $P -f "$HERE/recovery.sql"
[ "$($P -Atc "$ROWS")" = "$R1" ] && [ "$($P -Atc "SELECT has_function_privilege('service_role','allocate_seller_monthly_commission(uuid,uuid,bigint,timestamptz)','execute') OR has_function_privilege('authenticated','owner_set_seller_custom_rate(uuid,int,timestamptz,timestamptz,text,uuid)','execute')")" = f ] || { echo "recovery failed"; exit 1; }
$P -f "$HERE/recovery-undo.sql"
[ "$($P -Atc "SELECT has_function_privilege('service_role','allocate_seller_monthly_commission(uuid,uuid,bigint,timestamptz)','execute')")" = t ] || { echo "recovery undo failed"; exit 1; }
ok "switch-off keeps every record; undo restores"
# 20. The rehearsal-only removal refuses while records exist.
if $P -f "$HERE/rollback.sql" >/dev/null 2>"$D/rb"; then echo "rollback ran with records"; exit 1; fi
grep -q "Seller tier records exist" "$D/rb" || { cat "$D/rb"; exit 1; }
ok "removal refused while records exist"
# 21. On an empty copy the removal leaves nothing behind.
$P -c "ALTER TABLE seller_tier_qualifications DISABLE TRIGGER USER; ALTER TABLE seller_custom_rates DISABLE TRIGGER USER; TRUNCATE seller_tier_qualifications, seller_custom_rates, seller_monthly_fee_allocations;"
$P -f "$HERE/rollback.sql"
[ "$($P -Atc "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname ~ 'seller_(fee_month|tier|month_eligible|selling_rate|custom_rate)|monthly_commission|qualify_seller'")/$($P -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename ~ 'seller_(tier|custom|monthly)'")" = "0/0" ] || { echo "rollback left objects"; exit 1; }
ok "removal on an empty copy leaves nothing"
echo "ALL PASS: $N checks"
