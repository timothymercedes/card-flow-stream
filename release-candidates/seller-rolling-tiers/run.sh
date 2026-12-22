#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database.
set -euo pipefail
for d in /nix/store/*-postgresql-1[5-9]*/bin; do [ -x "$d/initdb" ] && { export PATH="$d:$PATH"; break; }; done
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hashes.txt "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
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
CREATE TABLE public.profiles(id uuid PRIMARY KEY, is_seller boolean, seller_status text);
CREATE TABLE public.listings(id uuid PRIMARY KEY, channel text NOT NULL DEFAULT 'marketplace');
CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, buyer_id uuid, listing_id uuid, stream_id uuid, vault_offer_id uuid, amount numeric NOT NULL, shipping_amount numeric NOT NULL DEFAULT 0,
  refunded_amount numeric, refunded_at timestamptz, status text NOT NULL DEFAULT 'delivered', payment_status text NOT NULL DEFAULT 'paid', paid_at timestamptz, delivered_at timestamptz,
  company_retail boolean NOT NULL DEFAULT false, is_giveaway boolean NOT NULL DEFAULT false, tax_cents int NOT NULL DEFAULT 0, commission_amount numeric);
CREATE TABLE public.disputes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, lifecycle_status public.dispute_lifecycle NOT NULL DEFAULT 'opened');
-- The weekly record that must stay exactly as it is (historical fees).
CREATE TABLE public.seller_commission_allocations(order_id uuid PRIMARY KEY, seller_id uuid, commission_cents bigint, status text, updated_at timestamptz);
INSERT INTO seller_commission_allocations VALUES ('aaaaaaaa-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001',2500,'confirmed',NULL);
-- The live new-seller promotion tables (0100 + later columns), with the live default rate of 3%.
CREATE TABLE public.promotion_enrollments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program text NOT NULL DEFAULT 'intro_3pct', user_id uuid, linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  identity_keys text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'eligible', rate_bps integer NOT NULL DEFAULT 300, cap_cents bigint NOT NULL DEFAULT 300000, used_cents bigint NOT NULL DEFAULT 0,
  reserved_cents bigint NOT NULL DEFAULT 0, activated_at timestamptz, expires_at timestamptz, activated_by uuid, created_by uuid, note text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.promotion_enrollment_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), enrollment_id uuid, user_id uuid, actor_id uuid, action text NOT NULL, note text, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.promotion_order_usage (order_id uuid PRIMARY KEY, enrollment_id uuid, seller_id uuid, sale_cents bigint, promo_cents bigint, standard_commission_cents bigint, commission_cents bigint,
  status text NOT NULL DEFAULT 'applied', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), returned_cents bigint NOT NULL DEFAULT 0, reason text, finalized_at timestamptz);
INSERT INTO promotion_enrollments(id, user_id, status, activated_at, expires_at) VALUES ('99999999-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000041','active','2027-01-01 00:00+00','2027-01-15 00:00+00'); -- enrolled before this package, at 3%
INSERT INTO user_roles VALUES ('00000000-0000-4000-8000-00000000000a','owner'),('00000000-0000-4000-8000-00000000000b','admin');
INSERT INTO listings VALUES ('bbbbbbbb-0000-4000-8000-000000000001','marketplace'),('bbbbbbbb-0000-4000-8000-000000000002','bazaar'),('bbbbbbbb-0000-4000-8000-000000000003','pb_store');
-- Rehearsal helpers.
CREATE FUNCTION sid(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
CREATE FUNCTION t_sale(_seller uuid, _dollars numeric, _delivered timestamptz) RETURNS uuid LANGUAGE sql AS
$$ INSERT INTO orders(seller_id, listing_id, amount, paid_at, delivered_at) VALUES (_seller, 'bbbbbbbb-0000-4000-8000-000000000001', _dollars, _delivered - interval '3 days', _delivered) RETURNING id $$;
SQL
$P -f "$HERE/live-promo-functions.sql"
while read -r NAME HASH; do
  [ "$($P -Atc "SELECT md5(prosrc) FROM pg_proc WHERE proname='$NAME' AND pronamespace='public'::regnamespace")" = "$HASH" ] || { echo "$NAME differs from the live database"; exit 1; }
done < "$HERE/live-hashes.txt"
ok "promotion steps used here are the ones running live (4 hashes)"
$P -f "$HERE/apply.sql"
$P <<'SQL'
CREATE FUNCTION t_events(_seller uuid) RETURNS text LANGUAGE sql AS
$$ SELECT coalesce(string_agg(kind || '@' || to_char(at AT TIME ZONE 'UTC', 'MM-DD HH24:MI') || '>' || to_tier || '/' || to_rate_bps || '/' || coalesce(to_char(protected_until AT TIME ZONE 'UTC', 'MM-DD HH24:MI'), '-'), ' ' ORDER BY at, created_at, id), '') FROM seller_tier_events WHERE seller_id = _seller $$;
SQL
$P -c "SET timezone = 'America/New_York'" >/dev/null
FP="SELECT md5((SELECT string_agg(order_id||':'||commission_cents||':'||status, ',' ORDER BY order_id) FROM seller_commission_allocations) || (SELECT coalesce(string_agg(id||':'||amount||':'||coalesce(commission_amount::text,'-'), ',' ORDER BY id),'') FROM orders))"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE r record; BEGIN
 -- All seven thresholds, one cent below and exactly at each.
 FOR r IN SELECT * FROM (VALUES (0::bigint,'standard',800,0),(1499999,'standard',800,0),(1500000,'bronze',700,1),(3499999,'bronze',700,1),(3500000,'silver',600,2),(6499999,'silver',600,2),
   (6500000,'gold',500,3),(9999999,'gold',500,3),(10000000,'platinum',450,4),(14999999,'platinum',450,4),(15000000,'diamond',400,5),(19999999,'diamond',400,5),
   (20000000,'elite',300,6),(99999999999,'elite',300,6),(-5,'standard',800,0)) v(c,t,b,k) LOOP
   IF (SELECT (tier_name, tier_rate_bps, tier_rank) IS DISTINCT FROM (r.t, r.b, r.k) FROM seller_tier_for(r.c)) OR seller_tier_rank(r.t) <> r.k THEN RAISE EXCEPTION 'tier boundary % -> %', r.c, r.t; END IF;
 END LOOP;
END $$;
SQL
ok "all seven thresholds, one cent below and exactly at each"
$P <<'SQL'
SET timezone = 'America/New_York';
-- Seller 1: what counts and what does not, all delivered 2027-01-10 12:00 UTC.
INSERT INTO orders(id, seller_id, listing_id, stream_id, amount, shipping_amount, refunded_amount, refunded_at, status, payment_status, delivered_at, company_retail, is_giveaway) VALUES
 ('cccccccc-0000-4000-8000-000000000001',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 6005.00, 5.00, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,false), -- Marketplace: 6000 counts, shipping 5 does not
 ('cccccccc-0000-4000-8000-000000000002',sid(1),NULL,'dddddddd-0000-4000-8000-000000000001', 4000.00, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,false), -- Live: 4000 counts
 ('cccccccc-0000-4000-8000-000000000003',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 900.00, 0, 900.00,'2027-01-11 00:00+00','refunded','refunded','2027-01-10 12:00+00',false,false), -- refunded
 ('cccccccc-0000-4000-8000-000000000004',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 800.00, 0, NULL, NULL,'cancelled','paid','2027-01-10 12:00+00',false,false), -- cancelled
 ('cccccccc-0000-4000-8000-000000000005',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 700.00, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,false), -- open dispute
 ('cccccccc-0000-4000-8000-000000000006',sid(1),'bbbbbbbb-0000-4000-8000-000000000002',NULL, 600.00, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,false), -- PB Bazaar
 ('cccccccc-0000-4000-8000-000000000007',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 500.00, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',true,false),  -- company retail
 ('cccccccc-0000-4000-8000-000000000008',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 400.00, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,true),  -- giveaway
 ('cccccccc-0000-4000-8000-000000000009',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 300.00, 0, NULL, NULL,'shipped','paid',NULL,false,false),                   -- paid, not delivered
 ('cccccccc-0000-4000-8000-00000000000a',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 200.00, 0, NULL, NULL,'delivered','pending','2027-01-10 12:00+00',false,false), -- never paid
 ('cccccccc-0000-4000-8000-00000000000c',sid(1),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 50.00, 0, 20.00, NULL,'delivered','paid','2027-01-10 12:00+00',false,false),  -- partial refund: 30 counts
 ('cccccccc-0000-4000-8000-00000000000d',sid(2),'bbbbbbbb-0000-4000-8000-000000000001',NULL, 14999.99, 0, NULL, NULL,'delivered','paid','2027-01-10 12:00+00',false,false); -- another seller, one cent short of Bronze
INSERT INTO disputes(order_id, lifecycle_status) VALUES ('cccccccc-0000-4000-8000-000000000005','under_review'), ('cccccccc-0000-4000-8000-000000000001','closed');
DO $$ BEGIN
 -- Marketplace and Live together; shipping, refunds, cancellations, disputes, company retail, giveaways, unpaid and undelivered left out.
 IF seller_rolling_eligible_cents(sid(1), '2027-01-10 12:00+00') <> 1003000 THEN RAISE EXCEPTION 'eligible sales %', seller_rolling_eligible_cents(sid(1), '2027-01-10 12:00+00'); END IF;
 -- An individual sale counts from the second it is delivered until exactly 720 hours later, and not one second longer.
 IF seller_rolling_eligible_cents(sid(1), '2027-01-10 11:59:59+00') <> 0 OR seller_rolling_eligible_cents(sid(1), '2027-02-09 11:59:59+00') <> 1003000
    OR seller_rolling_eligible_cents(sid(1), '2027-02-09 12:00:00+00') <> 0 THEN RAISE EXCEPTION 'sale expiry boundary'; END IF;
 -- The 30 days are 720 real hours even across a clock change (US clocks move on 2027-03-14; the session is in Eastern Time).
 PERFORM t_sale(sid(3), 100, '2027-03-01 12:00+00');
 IF seller_rolling_eligible_cents(sid(3), '2027-03-31 11:59:59+00') <> 10000 OR seller_rolling_eligible_cents(sid(3), '2027-03-31 12:00:00+00') <> 0 THEN RAISE EXCEPTION 'clock change boundary'; END IF;
 -- One cent short of a threshold stays in the lower tier.
 IF seller_tier_refresh(sid(2), '2027-01-10 12:00+00')->>'tier' <> 'standard' OR (seller_tier_refresh(sid(2), '2027-01-10 12:00+00')->>'protected_until') IS NOT NULL THEN RAISE EXCEPTION 'one cent short'; END IF;
END $$;
SQL
ok "eligible sales: Marketplace + Live, shipping, refunds, cancellations, disputes, retail, giveaways excluded"
ok "individual sale expires exactly 720 hours after delivery"; ok "date and time boundaries, including a clock change"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE s jsonb; a jsonb; b jsonb; o1 uuid := 'eeeeeeee-0000-4000-8000-000000000011'; o2 uuid := 'eeeeeeee-0000-4000-8000-000000000012';
BEGIN
 -- Seller 11: starts Standard with no protection. $10,000 delivered Jan 2 10:00, $5,000 delivered Jan 5 09:00.
 s := seller_tier_refresh(sid(11), '2027-01-01 00:00+00');
 IF s->>'tier' <> 'standard' OR (s->>'rate_bps')::int <> 800 OR (s->>'protected_until') IS NOT NULL THEN RAISE EXCEPTION 'start %', s; END IF;
 PERFORM t_sale(sid(11), 10000, '2027-01-02 10:00+00'); PERFORM t_sale(sid(11), 5000, '2027-01-05 09:00+00');
 -- Asked only on Jan 20, the upgrade is still dated the moment the balance reached $15,000, and protection runs 720 hours from then.
 s := seller_tier_refresh(sid(11), '2027-01-20 00:00+00');
 IF s->>'tier' <> 'bronze' OR (s->>'rate_bps')::int <> 700 OR (s->>'earned_at')::timestamptz <> '2027-01-05 09:00+00' OR (s->>'protected_until')::timestamptz <> '2027-02-04 09:00+00' THEN RAISE EXCEPTION 'upgrade %', s; END IF;
 -- Protected rate: by Feb 2 the Jan 2 sale has expired (balance $5,000), yet the fee stays 7%.
 a := allocate_seller_tier_commission(o1, sid(11), 12345, '2027-02-02 12:00+00');
 IF (a->>'commission_cents')::int <> 864 OR (a->>'rate_bps')::int <> 700 OR a->>'tier' <> 'bronze' OR seller_rolling_eligible_cents(sid(11), '2027-02-02 12:00+00') <> 500000 THEN RAISE EXCEPTION 'protected fee %', a; END IF;
 -- A small sale does not restart the protection period.
 PERFORM t_sale(sid(11), 50, '2027-02-02 13:00+00');
 s := seller_tier_refresh(sid(11), '2027-02-03 00:00+00');
 IF (s->>'protected_until')::timestamptz <> '2027-02-04 09:00+00' OR s->>'tier' <> 'bronze' THEN RAISE EXCEPTION 'small sale moved protection %', s; END IF;
 -- One second before protection ends the rate still holds; when it ends the balance ($50) earns Standard, from then on.
 IF seller_tier_refresh(sid(11), '2027-02-04 08:59:59+00')->>'tier' <> 'bronze' THEN RAISE EXCEPTION 'ended early'; END IF;
 s := seller_tier_refresh(sid(11), '2027-02-10 00:00+00');
 IF s->>'tier' <> 'standard' OR (s->>'rate_bps')::int <> 800 OR (s->>'protected_until') IS NOT NULL OR (s->>'earned_at')::timestamptz <> '2027-02-04 09:00+00' THEN RAISE EXCEPTION 'downgrade %', s; END IF;
 b := allocate_seller_tier_commission(o2, sid(11), 12345, '2027-02-10 12:00+00');
 IF (b->>'commission_cents')::int <> 988 OR (b->>'rate_bps')::int <> 800 THEN RAISE EXCEPTION 'fee after downgrade %', b; END IF;
 -- Prospective only: the sale charged 7% keeps 7% after the downgrade, on a retry too.
 IF allocate_seller_tier_commission(o1, sid(11), 12345, '2027-02-11 12:00+00') <> a OR (SELECT fee_cents FROM seller_fee_allocations WHERE order_id = o1) <> 864 THEN RAISE EXCEPTION 'past fee changed'; END IF;
 IF t_events(sid(11)) <> 'start@01-01 00:00>standard/800/- upgrade@01-05 09:00>bronze/700/02-04 09:00 downgrade@02-04 09:00>standard/800/-' THEN RAISE EXCEPTION 'history %', t_events(sid(11)); END IF;
END $$;
SQL
ok "automatic upgrade the moment the threshold is reached"; ok "protected rate holds while older sales expire"; ok "a small sale does not restart protection"
ok "automatic downgrade when protection ends"; ok "rate changes apply to later sales only; past fees kept"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE s jsonb;
BEGIN
 -- Seller 12, renewal: $18,000 on Jan 3 (Bronze until Feb 2), $16,000 on Jan 25. At the Feb 2 review the balance is $16,000:
 -- still Bronze, so protection renews to Mar 4. Nothing more is sold; at Mar 4 the balance is $0 and the seller moves to Standard.
 PERFORM seller_tier_refresh(sid(12), '2027-01-01 00:00+00');
 PERFORM t_sale(sid(12), 18000, '2027-01-03 00:00+00'); PERFORM t_sale(sid(12), 16000, '2027-01-25 00:00+00');
 s := seller_tier_refresh(sid(12), '2027-02-20 00:00+00');
 IF s->>'tier' <> 'bronze' OR (s->>'protected_until')::timestamptz <> '2027-03-04 00:00+00' THEN RAISE EXCEPTION 'renewal %', s; END IF;
 s := seller_tier_refresh(sid(12), '2027-03-10 00:00+00');
 IF t_events(sid(12)) <> 'start@01-01 00:00>standard/800/- upgrade@01-03 00:00>bronze/700/02-02 00:00 renewal@02-02 00:00>bronze/700/03-04 00:00 downgrade@03-04 00:00>standard/800/-' THEN RAISE EXCEPTION 'renewal history %', t_events(sid(12)); END IF;
 -- Seller 13, upgrade during protection: $15,000 Jan 3 (Bronze until Feb 2), $20,000 Jan 20 -> $35,000 = Silver, new protection until Feb 19.
 PERFORM seller_tier_refresh(sid(13), '2027-01-01 00:00+00');
 PERFORM t_sale(sid(13), 15000, '2027-01-03 00:00+00'); PERFORM t_sale(sid(13), 20000, '2027-01-20 00:00+00');
 s := seller_tier_refresh(sid(13), '2027-02-05 00:00+00');
 -- On Feb 5 the first sale has expired (balance $20,000 would be Bronze) but Silver 6% is protected until Feb 19.
 IF s->>'tier' <> 'silver' OR (s->>'rate_bps')::int <> 600 OR (s->>'protected_until')::timestamptz <> '2027-02-19 00:00+00' OR (s->>'rolling_cents')::bigint <> 2000000 THEN RAISE EXCEPTION 'upgrade in protection %', s; END IF;
 -- $16,000 more on Feb 10. At the Feb 19 review the balance is $16,000: the seller moves to Bronze (not Standard) with a new 30 days.
 PERFORM t_sale(sid(13), 16000, '2027-02-10 00:00+00');
 s := seller_tier_refresh(sid(13), '2027-02-25 00:00+00');
 IF s->>'tier' <> 'bronze' OR (s->>'protected_until')::timestamptz <> '2027-03-21 00:00+00' THEN RAISE EXCEPTION 'partial downgrade %', s; END IF;
 IF t_events(sid(13)) <> 'start@01-01 00:00>standard/800/- upgrade@01-03 00:00>bronze/700/02-02 00:00 upgrade@01-20 00:00>silver/600/02-19 00:00 downgrade@02-19 00:00>bronze/700/03-21 00:00' THEN RAISE EXCEPTION 'history 13 %', t_events(sid(13)); END IF;
 -- Elite is automatic: $200,000 delivered unlocks 3% with no invitation, and skips straight past the tiers between.
 PERFORM seller_tier_refresh(sid(14), '2027-01-01 00:00+00'); PERFORM t_sale(sid(14), 200000, '2027-01-04 00:00+00');
 s := seller_tier_refresh(sid(14), '2027-01-04 00:00:01+00');
 IF s->>'tier' <> 'elite' OR (s->>'rate_bps')::int <> 300 OR (SELECT count(*) FROM seller_tier_events WHERE seller_id = sid(14) AND kind = 'upgrade') <> 1 THEN RAISE EXCEPTION 'elite %', s; END IF;
 -- The same sales give the same history whether the tier is checked every six hours or once at the end.
 PERFORM seller_tier_refresh(sid(15), '2027-01-01 00:00+00'); PERFORM seller_tier_refresh(sid(16), '2027-01-01 00:00+00');
 PERFORM t_sale(x, d, t) FROM (VALUES (sid(15)),(sid(16))) s(x), (VALUES (9000, '2027-01-03 07:10+00'::timestamptz),(7000,'2027-01-09 22:40+00'),(16000,'2027-02-01 03:05+00'),(21000,'2027-02-12 15:30+00'),(400,'2027-03-02 01:00+00')) v(d, t);
 PERFORM seller_tier_refresh(sid(15), g) FROM generate_series('2027-01-01 06:00+00'::timestamptz, '2027-04-20 00:00+00', interval '6 hours') g;
 PERFORM seller_tier_refresh(sid(16), '2027-04-20 00:00+00');
 IF t_events(sid(15)) <> t_events(sid(16)) OR t_events(sid(16)) NOT LIKE '%upgrade%renewal%downgrade%' THEN RAISE EXCEPTION 'walk differs: % | %', t_events(sid(15)), t_events(sid(16)); END IF;
END $$;
SQL
ok "protection renews for 30 days when the seller still qualifies"; ok "upgrade during protection starts a new 30 days"; ok "at review the seller moves to the tier the balance earns, not always Standard"
ok "Elite is automatic at \$200,000"; ok "same history whether checked every six hours or once"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE s jsonb; o uuid; c uuid;
BEGIN
 -- Seller 21, refund and cancellation BEFORE qualifying: neither counts, so $15,000 of sales with $5,000 refunded is not Bronze.
 PERFORM seller_tier_refresh(sid(21), '2027-01-01 00:00+00');
 PERFORM t_sale(sid(21), 10000, '2027-01-03 00:00+00'); o := t_sale(sid(21), 5000, '2027-01-04 00:00+00'); c := t_sale(sid(21), 5000, '2027-01-04 00:00+00');
 UPDATE orders SET refunded_at = '2027-01-04 01:00+00', refunded_amount = 5000, status = 'refunded' WHERE id = o;
 UPDATE orders SET status = 'cancelled' WHERE id = c;
 IF seller_tier_refresh(sid(21), '2027-01-06 00:00+00')->>'tier' <> 'standard' THEN RAISE EXCEPTION 'refunded sale qualified'; END IF;
 -- Seller 22, refund AFTER qualifying: the protected rate stays until the review; at the review the refunded sale no longer counts.
 PERFORM seller_tier_refresh(sid(22), '2027-01-01 00:00+00');
 o := t_sale(sid(22), 16000, '2027-01-03 00:00+00'); PERFORM t_sale(sid(22), 15500, '2027-01-25 00:00+00');
 IF seller_tier_refresh(sid(22), '2027-01-05 00:00+00')->>'tier' <> 'bronze' THEN RAISE EXCEPTION 'bronze'; END IF;
 UPDATE orders SET refunded_at = '2027-01-26 00:00+00', refunded_amount = 15500, status = 'refunded' WHERE seller_id = sid(22) AND amount = 15500;
 s := seller_tier_refresh(sid(22), '2027-01-30 00:00+00');
 IF s->>'tier' <> 'bronze' OR (s->>'rolling_cents')::bigint <> 1600000 THEN RAISE EXCEPTION 'refund in protection %', s; END IF;
 s := seller_tier_refresh(sid(22), '2027-02-03 00:00+00');
 IF s->>'tier' <> 'standard' THEN RAISE EXCEPTION 'refund at review %', s; END IF;
END $$;
SQL
ok "refunded and cancelled sales never qualify"; ok "a refund during protection is felt at the review"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE ow uuid := '00000000-0000-4000-8000-00000000000a'; ad uuid := '00000000-0000-4000-8000-00000000000b'; f1 uuid; f2 uuid; fee jsonb; s jsonb; rq uuid := '22222222-2222-4222-8222-222222222222';
BEGIN
 -- Seller 31 reaches Bronze today with two sales; one ($9,000) is later found to be fraudulent.
 PERFORM seller_tier_refresh(sid(31), now() - interval '5 days');
 f1 := t_sale(sid(31), 9000, now() - interval '2 days'); f2 := t_sale(sid(31), 6500, now() - interval '1 day');
 fee := allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000031', sid(31), 10000);
 IF (fee->>'rate_bps')::int <> 700 THEN RAISE EXCEPTION 'bronze fee %', fee; END IF;
 -- Only the Owner or an Admin, never the seller, never on their own account, always with a reason and the seller's own orders.
 PERFORM set_config('test.uid', sid(31)::text, false);
 BEGIN PERFORM staff_remove_seller_qualification(sid(31), ARRAY[f1], 'I would like to keep my rate', rq); RAISE EXCEPTION 'seller ran review'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner or an Admin%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', ad::text, false);
 BEGIN PERFORM staff_remove_seller_qualification(ad, ARRAY[f1], 'Reviewing my own account', rq); RAISE EXCEPTION 'own account'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Staff cannot review their own%' THEN RAISE; END IF; END;
 BEGIN PERFORM staff_remove_seller_qualification(sid(31), ARRAY[f1], 'short', rq); RAISE EXCEPTION 'no reason'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Write the reason for this review%' THEN RAISE; END IF; END;
 BEGIN PERFORM staff_remove_seller_qualification(sid(31), ARRAY[(SELECT id FROM orders WHERE seller_id = sid(22) LIMIT 1)], 'Confirmed fraudulent transaction', rq); RAISE EXCEPTION 'other seller order'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Every order must belong to this seller%' THEN RAISE; END IF; END;
 -- The review removes the sale AND the protection it earned: the seller is Standard at once, for sales from now on.
 s := staff_remove_seller_qualification(sid(31), ARRAY[f1], 'Confirmed fraudulent transaction', rq);
 IF s->>'tier' <> 'standard' OR (s->>'protected_until') IS NOT NULL OR (s->>'rolling_cents')::bigint <> 650000 THEN RAISE EXCEPTION 'after review %', s; END IF;
 IF staff_remove_seller_qualification(sid(31), ARRAY[f1], 'Confirmed fraudulent transaction', rq) <> s OR (SELECT count(*) FROM seller_tier_events WHERE seller_id = sid(31) AND kind = 'protection_removed') <> 1 THEN RAISE EXCEPTION 'review twice'; END IF;
 PERFORM set_config('test.uid', '', false);
 IF (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000032', sid(31), 10000)->>'rate_bps')::int <> 800 THEN RAISE EXCEPTION 'fee after review'; END IF;
 -- The fee already charged at 7% is not changed, and the removed sale never counts again.
 IF (SELECT fee_cents FROM seller_fee_allocations WHERE order_id = 'eeeeeeee-0000-4000-8000-000000000031') <> 700 OR seller_rolling_eligible_cents(sid(31), now()) <> 650000 THEN RAISE EXCEPTION 'fraud aftermath'; END IF;
 IF (SELECT note || '/' || actor_id FROM seller_tier_events WHERE request_id = rq) <> 'Confirmed fraudulent transaction/' || ad THEN RAISE EXCEPTION 'review record'; END IF;
END $$;
SQL
ok "fraudulent qualification loses its protection at once"; ok "fraud review: Owner or Admin only, not own account, reason, once per request"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE a jsonb; b jsonb; o uuid := 'eeeeeeee-0000-4000-8000-000000000041'; e2 uuid; p1 bigint; p2 bigint; big uuid;
BEGIN
 -- New-seller promotion: enrollments made from now on are 5%; the one made before this package keeps its 3%.
 INSERT INTO promotion_enrollments(user_id, status, activated_at, expires_at) VALUES (sid(42), 'active', '2027-01-01 00:00+00', '2027-01-15 00:00+00') RETURNING id INTO e2;
 IF (SELECT rate_bps FROM promotion_enrollments WHERE id = e2) <> 500 OR (SELECT rate_bps FROM promotion_enrollments WHERE user_id = sid(41)) <> 300 THEN RAISE EXCEPTION 'promotion rate'; END IF;
 IF intro_promo_rate_bps(sid(42), '2027-01-05 00:00+00') <> 500 OR intro_promo_rate_bps(sid(41), '2027-01-05 00:00+00') <> 300
    OR intro_promo_rate_bps(sid(42), '2027-01-15 00:00+00') IS NOT NULL OR intro_promo_rate_bps(sid(42), '2026-12-31 23:59+00') IS NOT NULL OR intro_promo_rate_bps(sid(43), '2027-01-05 00:00+00') IS NOT NULL THEN RAISE EXCEPTION 'promotion window'; END IF;
 INSERT INTO profiles VALUES (sid(42), true, 'approved');
 -- A Standard seller (8%) in the promotion: a $100 sale is charged 5% through the live promotion step.
 INSERT INTO orders(id, seller_id, buyer_id, listing_id, amount, payment_status, status) VALUES (o, sid(42), sid(90), 'bbbbbbbb-0000-4000-8000-000000000001', 100, 'pending', 'pending');
 a := allocate_seller_tier_commission(o, sid(42), 10000, '2027-01-05 00:00+00');
 IF (a->>'commission_cents')::int <> 800 THEN RAISE EXCEPTION 'tier fee %', a; END IF;
 p1 := apply_intro_promo_commission(o, sid(42), 10000, (a->>'commission_cents')::bigint, '2027-01-05 00:00+00');
 IF p1 <> 500 THEN RAISE EXCEPTION 'promotional fee %', p1; END IF;
 -- A paid sale holds its place: the $100 is held against the $3,000 before payment, and used once paid.
 IF (SELECT reserved_cents FROM promotion_enrollments WHERE id = e2) <> 10000 THEN RAISE EXCEPTION 'allowance not held'; END IF;
 IF intro_promo_finalize(o, '2027-01-05 00:05+00') <> 500 THEN RAISE EXCEPTION 'paid promotional fee'; END IF;
 IF (SELECT used_cents || '/' || reserved_cents FROM promotion_enrollments WHERE id = e2) <> '10000/0' THEN RAISE EXCEPTION 'allowance not used'; END IF;
 -- Only $50 of allowance left on a $100 sale: 5% on $50 and the seller's own 8% on the other $50.
 UPDATE promotion_enrollments SET used_cents = 295000 WHERE id = e2;
 INSERT INTO orders(id, seller_id, buyer_id, listing_id, amount, payment_status, status) VALUES ('eeeeeeee-0000-4000-8000-000000000042', sid(42), sid(90), 'bbbbbbbb-0000-4000-8000-000000000001', 100, 'pending', 'pending');
 p2 := apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000042', sid(42), 10000, 800, '2027-01-06 00:00+00');
 IF p2 <> 650 THEN RAISE EXCEPTION 'split fee %', p2; END IF;
 -- A checkout retry on that order, which now holds the last of the allowance: the promotion is still offered and the order keeps its 650.
 IF intro_promo_rate_bps(sid(42), '2027-01-06 00:00+00') <> 500 THEN RAISE EXCEPTION 'promotion not offered on retry'; END IF;
 IF apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000042', sid(42), 10000, 800, '2027-01-06 00:01+00') <> 650 THEN RAISE EXCEPTION 'retry changed the fee'; END IF;
 -- A further sale finds no allowance left and pays the seller's own 8%; nothing more is held.
 INSERT INTO orders(id, seller_id, buyer_id, listing_id, amount, payment_status, status) VALUES ('eeeeeeee-0000-4000-8000-000000000043', sid(42), sid(90), 'bbbbbbbb-0000-4000-8000-000000000001', 100, 'pending', 'pending');
 IF apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000043', sid(42), 10000, 800, '2027-01-06 00:02+00') <> 800 THEN RAISE EXCEPTION 'fee past the limit'; END IF;
 IF (SELECT used_cents + reserved_cents FROM promotion_enrollments WHERE id = e2) <> 300000 THEN RAISE EXCEPTION 'allowance exceeded'; END IF;
 -- Promotional sales count toward the regular tier like any other delivered sale.
 UPDATE orders SET payment_status = 'paid', status = 'delivered', delivered_at = '2027-01-08 00:00+00' WHERE id = o;
 IF seller_rolling_eligible_cents(sid(42), '2027-01-08 00:00+00') <> 10000 THEN RAISE EXCEPTION 'promotional sale not counted'; END IF;
 -- Overlap: a seller in the promotion whose own rate is lower (Elite 3%) is offered 5% by the promotion; the lower valid
 -- rate is the seller's own, so the app must not draw on the promotion (sellerTierAllocation.test.ts proves it does not).
 INSERT INTO promotion_enrollments(user_id, status, activated_at, expires_at) VALUES (sid(44), 'active', '2027-01-01 00:00+00', '2027-01-15 00:00+00');
 PERFORM seller_tier_refresh(sid(44), '2027-01-01 00:00+00'); big := t_sale(sid(44), 200000, '2027-01-02 00:00+00');
 b := seller_selling_rate(sid(44), '2027-01-05 00:00+00');
 IF (b->>'rate_bps')::int <> 300 OR intro_promo_rate_bps(sid(44), '2027-01-05 00:00+00') <> 500 OR LEAST((b->>'rate_bps')::int, intro_promo_rate_bps(sid(44), '2027-01-05 00:00+00')) <> 300 THEN RAISE EXCEPTION 'overlap %', b; END IF;
END $$;
SQL
ok "promotion is 5% for new enrollments; earlier enrollments keep their rate"; ok "promotional allowance: held when checked out, used when paid, split at the limit, kept on a checkout retry"
ok "promotional sales count toward the tier"; ok "overlapping rates: the lower valid rate is identified"
$P <<'SQL'
SET timezone = 'America/New_York';
DO $$ DECLARE o uuid := '00000000-0000-4000-8000-00000000000a'; ad uuid := '00000000-0000-4000-8000-00000000000b'; rq uuid := '11111111-1111-4111-8111-111111111111'; id uuid; r jsonb; a jsonb;
BEGIN
 -- Order fee rules: retry returns the same answer; an unpaid order whose amount changed is re-priced at the same rate; a paid order never.
 a := allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000051', sid(51), 12345, '2027-01-05 00:00+00');
 IF allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000051', sid(51), 12345, '2027-01-06 00:00+00') <> a OR (a->>'commission_cents')::int <> 988 THEN RAISE EXCEPTION 'retry'; END IF;
 IF (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000051', sid(51), 10000, '2027-01-07 00:00+00')->>'commission_cents')::int <> 800 THEN RAISE EXCEPTION 'reprice'; END IF;
 INSERT INTO orders(id, seller_id, amount, payment_status, status) VALUES ('eeeeeeee-0000-4000-8000-000000000051', sid(51), 100, 'paid', 'paid');
 IF (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000051', sid(51), 99999, '2027-01-08 00:00+00')->>'commission_cents')::int <> 800 THEN RAISE EXCEPTION 'paid order repriced'; END IF;
 BEGIN PERFORM allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000051', sid(52), 100); RAISE EXCEPTION 'cross seller'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'This order belongs to another seller%' THEN RAISE; END IF; END;
 BEGIN PERFORM allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000052', sid(52), -1); RAISE EXCEPTION 'negative'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'sale must be non-negative%' THEN RAISE; END IF; END;
 IF (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000053', sid(52), 0, '2027-01-05 00:00+00')->>'commission_cents')::int <> 0 THEN RAISE EXCEPTION 'zero sale'; END IF;
 -- Platinum is 4.5%: $100.00 pays $4.50, $0.11 pays nothing and $0.12 pays one cent (whole cents, half up).
 PERFORM seller_tier_refresh(sid(53), '2027-01-01 00:00+00'); PERFORM t_sale(sid(53), 100000, '2027-01-02 00:00+00');
 IF (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000054', sid(53), 10000, '2027-01-05 00:00+00')->>'commission_cents')::int <> 450
    OR (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000055', sid(53), 11, '2027-01-05 00:00+00')->>'commission_cents')::int <> 0
    OR (allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-000000000056', sid(53), 12, '2027-01-05 00:00+00')->>'commission_cents')::int <> 1 THEN RAISE EXCEPTION 'platinum fee'; END IF;
 -- Personal agreements: Owner only, never on the Owner's own account, never above 8%, with a reason, once per request.
 PERFORM set_config('test.uid', ad::text, false);
 BEGIN PERFORM owner_set_seller_custom_rate(sid(54), 400, '2027-01-01 00:00+00', NULL, 'Invitation agreement for a launch partner', rq); RAISE EXCEPTION 'admin set a rate'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Only the Owner can set%' THEN RAISE; END IF; END;
 PERFORM set_config('test.uid', o::text, false);
 BEGIN PERFORM owner_set_seller_custom_rate(o, 100, now(), NULL, 'Owner account personal agreement', rq); RAISE EXCEPTION 'owner own account'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The Owner cannot set a personal rate on their own%' THEN RAISE; END IF; END;
 BEGIN PERFORM owner_set_seller_custom_rate(sid(54), 900, now(), NULL, 'Invitation agreement for a launch partner', rq); RAISE EXCEPTION 'above standard'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'The rate must be between%' THEN RAISE; END IF; END;
 id := owner_set_seller_custom_rate(sid(54), 400, '2027-01-10 00:00+00', '2027-03-01 00:00+00', 'Invitation agreement for a launch partner', rq);
 IF owner_set_seller_custom_rate(sid(54), 400, '2027-01-10 00:00+00', '2027-03-01 00:00+00', 'Invitation agreement for a launch partner', rq) <> id OR (SELECT count(*) FROM seller_custom_rates) <> 1 THEN RAISE EXCEPTION 'agreement twice'; END IF;
 -- The agreement applies only inside its dates and only while it is the lower rate.
 r := seller_selling_rate(sid(54), '2027-01-17 00:00+00');
 IF (r->>'rate_bps')::int <> 400 OR r->>'source' <> 'custom' OR (r->>'tier_rate_bps')::int <> 800 THEN RAISE EXCEPTION 'agreement rate %', r; END IF;
 IF (seller_selling_rate(sid(54), '2027-03-02 00:00+00')->>'rate_bps')::int <> 800 THEN RAISE EXCEPTION 'agreement outside dates'; END IF;
 PERFORM owner_set_seller_custom_rate(sid(44), 400, '2027-01-06 00:00+00', NULL, 'Agreement above the seller''s own Elite rate', gen_random_uuid());
 r := seller_selling_rate(sid(44), '2027-01-07 00:00+00');
 IF (r->>'rate_bps')::int <> 300 OR r->>'source' <> 'tier' THEN RAISE EXCEPTION 'agreement overrode a lower tier rate %', r; END IF;
 IF NOT owner_end_seller_custom_rate(id, 'Agreement ended by mutual decision') OR owner_end_seller_custom_rate(id, 'Agreement ended by mutual decision') THEN RAISE EXCEPTION 'end once'; END IF;
 PERFORM set_config('test.uid', '', false);
 -- History is permanent, even for the database owner.
 BEGIN UPDATE seller_tier_events SET to_rate_bps = 300; RAISE EXCEPTION 'edited'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM seller_tier_events; RAISE EXCEPTION 'deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN TRUNCATE seller_tier_events; RAISE EXCEPTION 'emptied'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN DELETE FROM seller_tier_excluded_orders; RAISE EXCEPTION 'exclusion deleted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 BEGIN UPDATE seller_custom_rates SET rate_bps = 0; RAISE EXCEPTION 'agreement edited'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Seller tier history is permanent%' THEN RAISE; END IF; END;
 -- Permissions: browsers cannot price orders, refresh tiers, read balances or write any table; signed-out visitors read nothing.
 IF has_function_privilege('authenticated','allocate_seller_tier_commission(uuid,uuid,bigint,timestamptz)','execute') OR has_function_privilege('anon','allocate_seller_tier_commission(uuid,uuid,bigint,timestamptz)','execute')
    OR has_function_privilege('authenticated','seller_tier_refresh(uuid,timestamptz)','execute') OR has_function_privilege('authenticated','seller_selling_rate(uuid,timestamptz)','execute')
    OR has_function_privilege('authenticated','seller_rolling_eligible_cents(uuid,timestamptz)','execute') OR has_function_privilege('authenticated','seller_tier_review_due(timestamptz,int)','execute')
    OR has_function_privilege('authenticated','claim_seller_tier_notice(uuid,text,text)','execute') OR has_function_privilege('authenticated','intro_promo_rate_bps(uuid,timestamptz)','execute')
    OR has_function_privilege('anon','staff_remove_seller_qualification(uuid,uuid[],text,uuid)','execute') OR has_function_privilege('anon','owner_set_seller_custom_rate(uuid,int,timestamptz,timestamptz,text,uuid)','execute')
    OR has_table_privilege('authenticated','seller_tier_status','insert') OR has_table_privilege('authenticated','seller_tier_status','update') OR has_table_privilege('authenticated','seller_tier_events','insert')
    OR has_table_privilege('authenticated','seller_custom_rates','update') OR has_table_privilege('authenticated','seller_fee_allocations','insert') OR has_table_privilege('authenticated','seller_tier_excluded_orders','insert')
    OR has_table_privilege('authenticated','seller_tier_notices','select') OR has_table_privilege('anon','seller_tier_status','select') OR has_table_privilege('anon','seller_tier_events','select')
    OR has_table_privilege('anon','seller_custom_rates','select') OR has_table_privilege('anon','seller_fee_allocations','select') THEN RAISE EXCEPTION 'permissions'; END IF;
END $$;
-- Seller privacy: a seller reads only their own tier, history and order fees; another seller's are invisible; an Admin
-- reads none of them (only the fraud exclusions); the Owner reads all.
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-000000000011';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_status) <> 1 OR (SELECT count(*) FROM seller_tier_events) <> 3 OR (SELECT count(*) FROM seller_fee_allocations) <> 2 OR (SELECT count(*) FROM seller_tier_excluded_orders) <> 0
  OR EXISTS (SELECT 1 FROM seller_tier_status WHERE seller_id <> auth.uid()) OR EXISTS (SELECT 1 FROM seller_tier_events WHERE seller_id <> auth.uid()) OR EXISTS (SELECT 1 FROM seller_fee_allocations WHERE seller_id <> auth.uid()) THEN RAISE EXCEPTION 'seller own rows'; END IF; END $$;
SET test.uid = '00000000-0000-4000-8000-000000000054';
DO $$ BEGIN IF (SELECT count(*) FROM seller_custom_rates) <> 1 OR EXISTS (SELECT 1 FROM seller_tier_events WHERE seller_id = sid(11)) THEN RAISE EXCEPTION 'seller sees another seller'; END IF; END $$;
SET test.uid = '00000000-0000-4000-8000-00000000000b';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_status) + (SELECT count(*) FROM seller_tier_events) + (SELECT count(*) FROM seller_custom_rates) + (SELECT count(*) FROM seller_fee_allocations) <> 0 OR (SELECT count(*) FROM seller_tier_excluded_orders) <> 1 THEN RAISE EXCEPTION 'admin read rows'; END IF; END $$;
SET test.uid = '00000000-0000-4000-8000-00000000000a';
DO $$ BEGIN IF (SELECT count(*) FROM seller_tier_status) < 12 OR (SELECT count(*) FROM seller_tier_events) < 20 OR (SELECT count(*) FROM seller_fee_allocations) < 8 OR (SELECT count(*) FROM seller_custom_rates) <> 2 THEN RAISE EXCEPTION 'owner rows'; END IF; END $$;
RESET ROLE; SET test.uid = '';
SQL
ok "order fee: retry, unpaid re-price at the same rate, paid never, wrong seller and negative refused"; ok "Platinum 4.5% in whole cents"
ok "personal agreements: Owner only, capped at 8%, never above the seller's own lower rate"; ok "history permanent"; ok "browser permissions"; ok "seller privacy: own records only, Admin none, Owner all"
# Concurrent transactions. Six simultaneous requests for the same order of a brand-new seller: one fee line, one tier line, one history line.
for i in 1 2 3 4 5 6; do $P -Atc "SELECT allocate_seller_tier_commission('eeeeeeee-0000-4000-8000-0000000000aa',sid(61),5000,'2027-01-05 00:00+00')->>'commission_cents'" & done > "$D/race"; wait
[ "$(sort -u "$D/race")" = 400 ] && [ "$($P -Atc "SELECT (SELECT count(*) FROM seller_fee_allocations WHERE order_id='eeeeeeee-0000-4000-8000-0000000000aa') || '/' || (SELECT count(*) FROM seller_tier_status WHERE seller_id=sid(61)) || '/' || (SELECT count(*) FROM seller_tier_events WHERE seller_id=sid(61))")" = "1/1/1" ] || { echo "race failed"; cat "$D/race"; exit 1; }
# Eight different orders priced at the same instant while a delivery has just crossed the Bronze threshold: every order gets 7%, and the upgrade is recorded once.
$P -Atc "SELECT t_sale(sid(61), 15000, '2027-01-06 00:00+00')" >/dev/null
for i in 1 2 3 4 5 6 7 8; do $P -Atc "SELECT allocate_seller_tier_commission(('eeeeeeee-0000-4000-8000-0000000000b$i')::uuid,sid(61),10000,'2027-01-07 00:00+00')->>'commission_cents'" & done > "$D/race2"; wait
[ "$(sort -u "$D/race2")" = 700 ] && [ "$($P -Atc "SELECT t_events(sid(61))")" = "start@01-05 00:00>standard/800/- upgrade@01-06 00:00>bronze/700/02-05 00:00" ] || { echo "upgrade race failed"; cat "$D/race2"; $P -Atc "SELECT t_events(sid(61))"; exit 1; }
ok "concurrent transactions: one fee per order, one upgrade, one history line"
# Scheduled upkeep finds sellers whose protection ended or who have uncounted deliveries, and a notice is claimed once.
$P -Atc "SELECT t_sale(sid(71), 15000, now() - interval '2 hours')" >/dev/null
[ "$($P -Atc "SELECT seller_tier_review_due(now(), 5000) > 0")" = t ] && [ "$($P -Atc "SELECT tier FROM seller_tier_status WHERE seller_id = sid(71)")" = bronze ] && [ "$($P -Atc "SELECT seller_tier_review_due(now(), 5000)")" = 0 ] || { echo "upkeep failed"; exit 1; }
[ "$($P -Atc "SELECT claim_seller_tier_notice(sid(71),'near_upgrade','p1')::text || claim_seller_tier_notice(sid(71),'near_upgrade','p1')::text || claim_seller_tier_notice(sid(71),'at_risk','p1')::text")" = truefalsetrue ] || { echo "notice claim failed"; exit 1; }
ok "scheduled upkeep records changes without a new sale; each notice is sent once"
# Fees already charged under the weekly rule, and the orders themselves, are untouched by tier checks and fee allocations.
[ "$($P -Atc "SELECT order_id||':'||commission_cents||':'||status FROM seller_commission_allocations")" = "aaaaaaaa-0000-4000-8000-000000000001:2500:confirmed" ] || { echo "weekly record changed"; exit 1; }
BEFORE=$($P -Atc "$FP"); $P -Atc "SELECT seller_tier_refresh(sid(2),'2027-06-03 12:00+00'), seller_tier_review_due('2027-06-03 12:00+00', 5000), allocate_seller_tier_commission(gen_random_uuid(),sid(2),777,'2027-06-03 12:00+00')" >/dev/null
[ "$($P -Atc "$FP")" = "$BEFORE" ] || { echo "orders or weekly fees changed"; exit 1; }
ok "historical fees: weekly fee history and orders untouched"
# Switch-off keeps every record and closes the entry points; undo reopens them.
ROWS="SELECT (SELECT count(*) FROM seller_tier_status)||'/'||(SELECT count(*) FROM seller_tier_events)||'/'||(SELECT count(*) FROM seller_custom_rates)||'/'||(SELECT count(*) FROM seller_fee_allocations)||'/'||(SELECT count(*) FROM seller_tier_excluded_orders)||'/'||(SELECT count(*) FROM promotion_enrollments)||'/'||(SELECT string_agg(rate_bps::text, ',' ORDER BY created_at, id) FROM promotion_enrollments)"
R1=$($P -Atc "$ROWS"); $P -f "$HERE/recovery.sql"
[ "$($P -Atc "$ROWS")" = "$R1" ] && [ "$($P -Atc "SELECT has_function_privilege('service_role','allocate_seller_tier_commission(uuid,uuid,bigint,timestamptz)','execute') OR has_function_privilege('authenticated','owner_set_seller_custom_rate(uuid,int,timestamptz,timestamptz,text,uuid)','execute') OR has_function_privilege('authenticated','staff_remove_seller_qualification(uuid,uuid[],text,uuid)','execute')")" = f ] \
  && [ "$($P -Atc "INSERT INTO promotion_enrollments(user_id) VALUES (sid(80)) RETURNING rate_bps")" = 300 ] || { echo "recovery failed"; exit 1; }
$P -f "$HERE/recovery-undo.sql"
[ "$($P -Atc "SELECT has_function_privilege('service_role','allocate_seller_tier_commission(uuid,uuid,bigint,timestamptz)','execute')")" = t ] && [ "$($P -Atc "INSERT INTO promotion_enrollments(user_id) VALUES (sid(81)) RETURNING rate_bps")" = 500 ] || { echo "recovery undo failed"; exit 1; }
ok "switch-off keeps every record and every enrollment's rate; undo restores"
# The rehearsal-only removal refuses while records exist.
if $P -f "$HERE/rollback.sql" >/dev/null 2>"$D/rb"; then echo "rollback ran with records"; exit 1; fi
grep -q "Seller tier records exist" "$D/rb" || { cat "$D/rb"; exit 1; }
ok "removal refused while records exist"
# On an empty copy the removal leaves nothing behind.
$P -c "ALTER TABLE seller_tier_events DISABLE TRIGGER USER; ALTER TABLE seller_custom_rates DISABLE TRIGGER USER; ALTER TABLE seller_tier_excluded_orders DISABLE TRIGGER USER; TRUNCATE seller_tier_status, seller_tier_events, seller_custom_rates, seller_fee_allocations, seller_tier_excluded_orders, seller_tier_notices;"
$P -f "$HERE/rollback.sql"
[ "$($P -Atc "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname ~ 'seller_(tier|rolling|selling_rate|custom_rate)|seller_tier_commission|staff_remove_seller|intro_promo_rate_bps'")/$($P -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename ~ 'seller_(tier|custom|fee)'")/$($P -Atc "SELECT count(*) FROM pg_indexes WHERE indexname='orders_seller_delivered_idx'")/$($P -Atc "SELECT column_default FROM information_schema.columns WHERE table_name='promotion_enrollments' AND column_name='rate_bps'")" = "0/0/0/300" ] || { echo "rollback left objects"; exit 1; }
ok "removal on an empty copy leaves nothing"
echo "ALL PASS: $N checks"
