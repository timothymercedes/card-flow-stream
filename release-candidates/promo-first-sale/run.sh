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
val() { $P -Atc "$1" 2>/dev/null; }
# is "what" "query" "expected": the expected values are the Owner's rules, written out by hand.
is() { local got; got=$(val "$2"); [ "$got" = "$3" ] || { echo "FAILED: $1"; echo "  expected: $3"; echo "  got:      $got"; exit 1; }; }
# A statement that must be refused with exactly this message (a loose "any error" would pass on unrelated failures).
refused() { local out; if out=$($P -c "$1" 2>&1); then echo "NOT REFUSED: $1"; exit 1; fi; echo "$out" | grep -qF "ERROR:  $2" || { echo "wrong refusal for: $1"; echo "$out"; exit 1; }; }
CHANGED="apply_intro_promo_commission intro_promo_rate_bps intro_promo_finalize orders_finalize_intro_promo return_intro_promo_allowance promotion_enrollments_activation_gate promotion_enrollments_no_restart"
hashes_live() { while read -r NAME HASH; do [ "$(val "SELECT md5(prosrc) FROM pg_proc WHERE proname='$NAME' AND pronamespace='public'::regnamespace")" = "$HASH" ] || { echo "$NAME differs from the live database"; return 1; }; done < "$HERE/live-hashes.txt"; }

$P <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO authenticated, anon, service_role;
-- The shared database hands every new function to browsers unless it is taken away by name.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TYPE public.dispute_lifecycle AS ENUM ('opened','evidence_pending','under_review','escalated','resolved_refund','resolved_rebook','resolved_partial','rejected','closed');
CREATE TABLE public.profiles(id uuid PRIMARY KEY, is_seller boolean, seller_status text, verification_status text, stripe_account_id text, stripe_charges_enabled boolean, stripe_payouts_enabled boolean);
CREATE TABLE public.listings(id uuid PRIMARY KEY, channel text NOT NULL DEFAULT 'marketplace');
CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, buyer_id uuid, listing_id uuid, stream_id uuid, vault_offer_id uuid, amount numeric NOT NULL, shipping_amount numeric NOT NULL DEFAULT 0,
  refunded_amount numeric, refunded_at timestamptz, status text NOT NULL DEFAULT 'pending', payment_status text NOT NULL DEFAULT 'pending', paid_at timestamptz, delivered_at timestamptz, carrier_delivered_at timestamptz,
  company_retail boolean NOT NULL DEFAULT false, is_giveaway boolean NOT NULL DEFAULT false, commission_amount numeric, seller_payout_amount numeric);
CREATE TABLE public.disputes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid, lifecycle_status public.dispute_lifecycle NOT NULL DEFAULT 'opened');
CREATE TABLE public.seller_tier_excluded_orders(order_id uuid PRIMARY KEY, seller_id uuid, reason text, excluded_by uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.seller_commission_allocations(order_id uuid PRIMARY KEY, seller_id uuid, commission_cents bigint, status text, updated_at timestamptz);
-- The live promotion tables as they are today (0100, 0101, 0236, default rate 5% since 0281).
CREATE TABLE public.promotion_enrollments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program text NOT NULL DEFAULT 'intro_3pct', user_id uuid, linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  identity_keys text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'eligible' CHECK (status IN ('eligible','active','completed','expired','revoked')), rate_bps integer NOT NULL DEFAULT 300,
  cap_cents bigint NOT NULL DEFAULT 300000, used_cents bigint NOT NULL DEFAULT 0 CHECK (used_cents >= 0), activated_at timestamptz, expires_at timestamptz, activated_by uuid, created_by uuid, note text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), reserved_cents bigint NOT NULL DEFAULT 0 CHECK (reserved_cents >= 0), CHECK (used_cents + reserved_cents <= cap_cents));
CREATE TABLE public.promotion_enrollment_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), enrollment_id uuid, user_id uuid, actor_id uuid, action text NOT NULL, note text, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.promotion_order_usage (order_id uuid PRIMARY KEY, enrollment_id uuid NOT NULL REFERENCES public.promotion_enrollments(id) ON DELETE RESTRICT, seller_id uuid, sale_cents bigint, promo_cents bigint,
  standard_commission_cents bigint, commission_cents bigint, status text NOT NULL DEFAULT 'applied' CHECK (status IN ('reserved','applied','released','lapsed','returned')), created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(), returned_cents bigint NOT NULL DEFAULT 0, reason text, finalized_at timestamptz);
INSERT INTO listings VALUES ('bbbbbbbb-0000-4000-8000-000000000001','marketplace'),('bbbbbbbb-0000-4000-8000-000000000002','bazaar'),('bbbbbbbb-0000-4000-8000-000000000003','pb_store');
CREATE FUNCTION sid(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
INSERT INTO profiles SELECT sid(n), true, 'approved', 'verified', 'acct_' || n, true, true FROM generate_series(1, 49) n;
SQL
$P -f "$HERE/live-functions.sql"
$P <<'SQL'
-- The live triggers (0235, 0236).
CREATE TRIGGER promotion_enrollments_activation_gate BEFORE INSERT OR UPDATE ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_activation_gate();
CREATE TRIGGER promotion_enrollments_once_per_seller_ins BEFORE INSERT ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_once_per_seller();
CREATE TRIGGER promotion_enrollments_once_per_seller_upd BEFORE UPDATE OF program, user_id, linked_user_ids, identity_keys ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_once_per_seller();
CREATE TRIGGER promotion_enrollments_no_restart_upd BEFORE UPDATE ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_no_restart();
CREATE TRIGGER promotion_enrollments_no_restart_del BEFORE DELETE ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_no_restart();
CREATE TRIGGER orders_finalize_intro_promo BEFORE UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_finalize_intro_promo();
CREATE TRIGGER orders_return_intro_promo AFTER UPDATE OF payment_status, refunded_at, refunded_amount, status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.return_intro_promo_allowance();
CREATE TABLE t_last(id uuid); INSERT INTO t_last VALUES (NULL);
-- One sale as checkout makes it: the regular 8% is worked out, the offer holds its part, the payment settles it.
-- Answers the selling fee finally on the order, in cents. Orders use fixed past dates so nothing depends on today's date.
CREATE FUNCTION t_sale(_seller uuid, _buyer uuid, _dollars numeric, _paid timestamptz, _delivered timestamptz DEFAULT NULL, _listing uuid DEFAULT 'bbbbbbbb-0000-4000-8000-000000000001') RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid(); v_c bigint := round(_dollars * 100); v_std bigint := round(_dollars * 8); v_q bigint;
BEGIN
  INSERT INTO orders(id, seller_id, buyer_id, listing_id, amount) VALUES (v_id, _seller, _buyer, _listing, _dollars);
  INSERT INTO seller_commission_allocations(order_id, seller_id, commission_cents, status) VALUES (v_id, _seller, v_std, 'reserved');
  v_q := apply_intro_promo_commission(v_id, _seller, v_c, v_std, _paid);
  UPDATE orders SET commission_amount = v_q / 100.0, seller_payout_amount = (v_c - v_q) / 100.0 WHERE id = v_id;
  UPDATE orders SET payment_status = 'paid', paid_at = _paid, status = 'paid' WHERE id = v_id;
  IF _delivered IS NOT NULL THEN UPDATE orders SET delivered_at = _delivered, status = 'delivered' WHERE id = v_id; END IF;
  UPDATE t_last SET id = v_id;
  RETURN (SELECT round(commission_amount * 100)::bigint FROM orders WHERE id = v_id);
END $$;
-- _n delivered $10 sales to different buyers, one minute apart; answers the fees charged as a list.
CREATE FUNCTION t_many(_seller uuid, _n int, _from timestamptz) RETURNS text LANGUAGE sql AS
$$ SELECT string_agg(DISTINCT t_sale(_seller, sid(50 + i), 10, _from + make_interval(mins => i), _from + make_interval(mins => i, hours => 1))::text, ',') FROM generate_series(1, _n) i $$;
CREATE FUNCTION t_enrol(_n int, _approved timestamptz, _linked uuid[] DEFAULT '{}') RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid; BEGIN
  INSERT INTO promotion_enrollments(user_id, linked_user_ids) VALUES (sid(_n), _linked) RETURNING id INTO v;
  UPDATE promotion_enrollments SET status = 'active', activated_at = _approved WHERE id = v;
  RETURN v;
END $$;
SQL
hashes_live; ok "the eleven promotion steps used here are the ones running live (hashes)"

# ---- Before the change: what is live today -------------------------------------------------------------------
# Seller 41 was approved under the earlier rule, at 3%, while 3% was the rate: 14 days from approval.
$P -c "INSERT INTO promotion_enrollments(user_id) VALUES (sid(41)); UPDATE promotion_enrollments SET status='active', activated_at='2024-01-01 00:00+00', expires_at='2024-01-15 00:00+00' WHERE user_id = sid(41)"
$P -c "ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 500"   # what migration 0281 did
$P -c "INSERT INTO promotion_enrollments(user_id) VALUES (sid(40))"
refused "UPDATE promotion_enrollments SET status='active', activated_at='2024-01-01 00:00+00' WHERE user_id = sid(40)" "the promotion lasts exactly 14 days from its start"
ok "today's rule reproduced: an approval must start exactly 14 days, so the period cannot wait for the first sale"
is "earlier-rule sale" "SELECT t_sale(sid(41), sid(50), 100, '2024-01-05 00:00+00', '2024-01-06 00:00+00')" 300

# ---- The change ------------------------------------------------------------------------------------------------
$P -f "$HERE/schema.sql"
$P <<'SQL'
CREATE FUNCTION t_row(_n int) RETURNS text LANGUAGE sql AS
$$ SELECT status || ' rate=' || rate_bps || ' used=' || used_cents || ' held=' || reserved_cents || ' first=' || coalesce(to_char(first_sale_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'), '-') || ' min_end=' || coalesce(to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI'), '-')
   FROM promotion_enrollments WHERE user_id = sid(_n) $$;
SQL
ok "the change applies"

# Approval no longer starts the clock.
refused "UPDATE promotion_enrollments SET status='active', activated_at='2024-01-01 00:00+00', expires_at='2024-01-15 00:00+00' WHERE user_id = sid(40)" "the promotion period starts with the first paid sale"
$P -c "SELECT t_enrol(1, '2024-01-01 00:00+00')" >/dev/null
is "waiting enrollment" "SELECT t_row(1)" "active rate=500 used=0 held=0 first=- min_end=-"
is "offer still waiting 60 days after approval" "SELECT intro_promo_rate_bps(sid(1), '2024-03-01 00:00+00')" 500
ok "approval gives 5% and starts no clock: 60 days later, with no sale yet, the full offer is still waiting"

# What does not start the period.
is "own purchase" "SELECT t_sale(sid(1), sid(1), 100, '2024-01-05 00:00+00', '2024-01-05 01:00+00')" 800
is "PB Hub sale" "SELECT t_sale(sid(1), sid(50), 100, '2024-01-06 00:00+00', '2024-01-06 01:00+00', 'bbbbbbbb-0000-4000-8000-000000000003')" 800
is "still waiting" "SELECT t_row(1)" "active rate=500 used=0 held=0 first=- min_end=-"
ok "the seller's own purchase and a PB Hub sale pay the regular 8% and do not start the period"

# The first paid sale: 5%, and the 14 days start at its payment.
is "first sale fee" "SELECT t_sale(sid(1), sid(51), 100, '2024-01-10 12:00+00', '2024-01-11 12:00+00')" 500
is "period started" "SELECT t_row(1)" "active rate=500 used=10000 held=0 first=2024-01-10 12:00 min_end=2024-01-24 12:00"
ok "the first paid sale is charged 5% (\$5.00 on \$100) and starts exactly 14 days from its payment"
is "last minute of day 14" "SELECT t_sale(sid(1), sid(52), 100, '2024-01-24 11:59+00', '2024-01-25 00:00+00')" 500
ok "a sale in the last minute of the 14 days is charged 5%"

# After the 14 days with fewer than 15 paid sales: extended.
is "completed so far" "SELECT intro_promo_completed_sales(id, '2024-02-20 00:00+00') FROM promotion_enrollments WHERE user_id = sid(1)" 2
is "day 41, 2 completed" "SELECT t_sale(sid(1), sid(53), 100, '2024-02-20 00:00+00', '2024-02-21 00:00+00')" 500
ok "41 days after the first sale with 2 paid sales the offer is extended: 5%"
is "eleven more" "SELECT t_many(sid(1), 11, '2024-02-22 00:00+00')" 50
is "14 paid sales" "SELECT intro_promo_completed_sales(id, '2024-03-01 00:00+00') FROM promotion_enrollments WHERE user_id = sid(1)" 14
# Live offers can be paid before the fee step runs. The 15th must not count itself and refuse its own offer rate.
$P -c "INSERT INTO orders(id, seller_id, buyer_id, amount, payment_status, status, paid_at) VALUES ('eeeeeeee-0000-4000-8000-000000000015', sid(1), sid(70), 100, 'paid', 'paid', '2024-03-01 00:00+00'); INSERT INTO seller_commission_allocations(order_id, seller_id, commission_cents, status) VALUES ('eeeeeeee-0000-4000-8000-000000000015', sid(1), 800, 'reserved')"
is "15th already-paid Live sale" "SELECT apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000015', sid(1), 10000, 800, '2024-03-01 00:00+00')" 500
ok "with 14 eligible paid sales the 15th is still charged 5%, including an already-paid Live sale"
is "15 paid before delivery" "SELECT intro_promo_completed_sales(id, '2024-03-01 00:30+00') FROM promotion_enrollments WHERE user_id = sid(1)" 15
is "next sale before the 15th is delivered" "SELECT t_sale(sid(1), sid(71), 100, '2024-03-01 12:00+00', '2024-03-03 00:00+00')" 800
is "after the 15th" "SELECT t_sale(sid(1), sid(72), 100, '2024-03-02 06:00+00', '2024-03-03 00:00+00')" 800
is "no offer rate any more" "SELECT coalesce(intro_promo_rate_bps(sid(1), '2024-03-02 06:00+00')::text, 'none')" none
ok "once 15 eligible payments have succeeded after the 14 days the offer ends before delivery: the next sale pays 8%"

# Minimum 14 days even with many sales.
$P -c "SELECT t_enrol(4, '2024-01-01 00:00+00')" >/dev/null
is "twenty quick sales" "SELECT t_many(sid(4), 20, '2024-01-02 00:00+00')" 50
is "20 completed" "SELECT intro_promo_completed_sales(id, '2024-01-10 00:00+00') FROM promotion_enrollments WHERE user_id = sid(4)" 20
is "day 13" "SELECT t_sale(sid(4), sid(73), 100, '2024-01-15 00:00+00', '2024-01-15 01:00+00')" 500
is "day 15" "SELECT t_sale(sid(4), sid(74), 100, '2024-01-17 00:00+00', '2024-01-17 01:00+00')" 800
ok "a seller with 20 paid sales keeps 5% for the full 14 days, and pays 8% from day 15"

# What does not count as a completed sale. Seller 3 has a linked second account (33).
$P -c "SELECT t_enrol(3, '2024-01-01 00:00+00', ARRAY[sid(33)])" >/dev/null
is "thirteen delivered ones" "SELECT t_many(sid(3), 13, '2024-01-02 00:00+00')" 50
is "paid but not delivered" "SELECT t_sale(sid(3), sid(75), 10, '2024-01-03 00:00+00')" 50
is "paid before delivery counts" "SELECT intro_promo_completed_sales(id, '2024-01-04 00:00+00') FROM promotion_enrollments WHERE user_id = sid(3)" 14
is "refunded" "SELECT t_sale(sid(3), sid(76), 10, '2024-01-03 00:01+00', '2024-01-03 02:00+00')" 50
$P -c "UPDATE orders SET status='refunded', payment_status='paid', refunded_amount=10, refunded_at='2024-01-04 00:00+00' WHERE id = (SELECT id FROM t_last)"
is "cancelled" "SELECT t_sale(sid(3), sid(77), 10, '2024-01-03 00:02+00', '2024-01-03 02:00+00')" 50
$P -c "UPDATE orders SET status='cancelled' WHERE id = (SELECT id FROM t_last)"
is "open dispute" "SELECT t_sale(sid(3), sid(78), 10, '2024-01-03 00:03+00', '2024-01-03 02:00+00')" 50
$P -c "INSERT INTO disputes(order_id) VALUES ((SELECT id FROM t_last))"
is "fraud review" "SELECT t_sale(sid(3), sid(79), 10, '2024-01-03 00:04+00', '2024-01-03 02:00+00')" 50
$P -c "INSERT INTO seller_tier_excluded_orders(order_id, seller_id, reason) VALUES ((SELECT id FROM t_last), sid(3), 'artificial')"
is "linked account buys" "SELECT t_sale(sid(3), sid(33), 10, '2024-01-03 00:05+00', '2024-01-03 02:00+00')" 80
is "linked account sells to the seller" "SELECT t_sale(sid(33), sid(3), 10, '2024-01-03 00:06+00', '2024-01-03 02:00+00')" 80
is "PB Bazaar" "SELECT t_sale(sid(3), sid(80), 10, '2024-01-03 00:07+00', '2024-01-03 02:00+00', 'bbbbbbbb-0000-4000-8000-000000000002')" 80
$P -c "INSERT INTO orders(seller_id, buyer_id, amount, is_giveaway, payment_status, status, paid_at, delivered_at) VALUES (sid(3), sid(81), 10, true, 'paid', 'delivered', '2024-01-03 00:08+00', '2024-01-03 02:00+00')"
$P -c "INSERT INTO orders(seller_id, buyer_id, amount, shipping_amount, payment_status, status, paid_at, delivered_at) VALUES (sid(3), sid(82), 5, 5, 'paid', 'delivered', '2024-01-03 00:09+00', '2024-01-03 02:00+00')"
is "only real paid sales" "SELECT intro_promo_completed_sales(id, '2024-02-20 00:00+00') FROM promotion_enrollments WHERE user_id = sid(3)" 14
is "still extended" "SELECT t_sale(sid(3), sid(83), 10, '2024-02-20 00:00+00', '2024-02-20 01:00+00')" 50
ok "an undelivered payment counts; refunded, cancelled, disputed, fraud-excluded, own or linked-account, PB Bazaar, giveaway and shipping-only orders do not (14 of 24 count)"
is "linked account's real sale counts once" "SELECT t_sale(sid(33), sid(84), 10, '2024-02-21 00:00+00', '2024-02-21 01:00+00')" 80
ok "purchases between the seller's own accounts never get 5%, and after the 15th completed sale a linked account pays 8% too"

# $3,000 is absolute.
$P -c "SELECT t_enrol(5, '2024-01-01 00:00+00')" >/dev/null
is "1500" "SELECT t_sale(sid(5), sid(51), 1500, '2024-01-02 00:00+00', '2024-01-03 00:00+00')" 7500
is "1450" "SELECT t_sale(sid(5), sid(52), 1450, '2024-01-02 01:00+00', '2024-01-03 00:00+00')" 7250
BIG=$(val "SELECT id FROM orders WHERE seller_id = sid(5) AND amount = 1450")
is "crossing the limit" "SELECT t_sale(sid(5), sid(53), 100, '2024-01-02 02:00+00', '2024-01-03 00:00+00')" 650
is "limit reached" "SELECT t_row(5)" "completed rate=500 used=300000 held=0 first=2024-01-02 00:00 min_end=2024-01-16 00:00"
is "after the limit, day 1" "SELECT t_sale(sid(5), sid(54), 100, '2024-01-02 03:00+00', '2024-01-03 00:00+00')" 800
is "after the limit, day 60, 4 completed" "SELECT t_sale(sid(5), sid(55), 100, '2024-03-02 00:00+00', '2024-03-03 00:00+00')" 800
is "no rate offered" "SELECT coalesce(intro_promo_rate_bps(sid(5), '2024-03-02 00:00+00')::text, 'none')" none
ok "\$3,000 is absolute: the sale that crosses it gets 5% only on the part inside (\$50 at 5% + \$50 at 8% = \$6.50), and everything after pays 8% inside the 14 days and with fewer than 15 sales alike"
$P -c "UPDATE orders SET status='refunded', refunded_amount=1450, refunded_at=now() WHERE id = '$BIG'"
is "refund gives the allowance back" "SELECT t_row(5)" "active rate=500 used=155000 held=0 first=2024-01-02 00:00 min_end=2024-01-16 00:00"
is "offer usable again" "SELECT t_sale(sid(5), sid(56), 100, '2024-03-04 00:00+00', '2024-03-05 00:00+00')" 500
ok "a refunded sale gives its part of the \$3,000 back and stops counting as completed"

# An order paid before its fee is worked out (offers taken in a live show).
$P -c "SELECT t_enrol(8, '2024-01-01 00:00+00')" >/dev/null
$P -c "INSERT INTO orders(id, seller_id, buyer_id, amount, payment_status, status, paid_at) VALUES ('eeeeeeee-0000-4000-8000-000000000008', sid(8), sid(51), 200, 'paid', 'paid', '2024-01-09 09:00+00')"
is "already-paid order" "SELECT apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000008', sid(8), 20000, 1600, '2024-01-09 09:00+00')" 1000
is "clock from its payment" "SELECT t_row(8)" "active rate=500 used=20000 held=0 first=2024-01-09 09:00 min_end=2024-01-23 09:00"
is "asking again changes nothing" "SELECT apply_intro_promo_commission('eeeeeeee-0000-4000-8000-000000000008', sid(8), 20000, 1600, '2024-02-09 09:00+00') || '/' || intro_promo_finalize('eeeeeeee-0000-4000-8000-000000000008', '2024-02-09 09:00+00') || '/' || t_row(8)" "1000/1000/active rate=500 used=20000 held=0 first=2024-01-09 09:00 min_end=2024-01-23 09:00"
ok "a Live sale already paid when its fee is worked out starts the period too, and repeating the step charges and counts nothing twice"

# The earlier rule is kept for an enrollment made under it.
is "earlier rule, day 14" "SELECT t_sale(sid(41), sid(51), 100, '2024-01-14 23:59+00', '2024-01-15 12:00+00')" 300
is "earlier rule, day 15, 2 completed" "SELECT t_sale(sid(41), sid(52), 100, '2024-01-15 00:01+00', '2024-01-16 00:00+00')" 800
is "earlier enrollment untouched" "SELECT t_row(41)" "active rate=300 used=20000 held=0 first=- min_end=2024-01-15 00:00"
ok "an enrollment approved under the earlier rule keeps its 3% and its 14 days from approval, with no extension"

# Protections.
refused "INSERT INTO promotion_enrollments(user_id) VALUES (sid(1))" "promotion already given to this seller"
refused "INSERT INTO promotion_enrollments(user_id, linked_user_ids) VALUES (sid(20), ARRAY[sid(3)])" "promotion already given to this seller"
ok "the offer is still given once: a second enrollment for the seller or for an account linked to one is refused"
$P -c "INSERT INTO orders(seller_id, buyer_id, amount, payment_status, status, paid_at) VALUES (sid(7), sid(51), 10, 'paid', 'paid', '2023-12-01 00:00+00'); INSERT INTO promotion_enrollments(user_id) VALUES (sid(7))"
refused "UPDATE promotion_enrollments SET status='active', activated_at='2024-01-01 00:00+00' WHERE user_id = sid(7)" "promotion cannot start: has_prior_sales"
ok "a seller who already has a successful sale still cannot be approved for it"
refused "UPDATE promotion_enrollments SET first_sale_at = '2024-06-01 00:00+00', expires_at = '2024-06-15 00:00+00' WHERE user_id = sid(1)" "the promotion window cannot change once it has started"
refused "UPDATE promotion_enrollments SET expires_at = '2025-01-01 00:00+00' WHERE user_id = sid(1)" "the promotion window cannot change once it has started"
refused "UPDATE promotion_enrollments SET expires_at = '2025-01-01 00:00+00' WHERE user_id = sid(41)" "the promotion window cannot change once it has started"
refused "UPDATE promotion_enrollments SET activated_at = '2024-06-01 00:00+00' WHERE user_id = sid(1)" "the promotion window cannot change once it has started"
$P -c "SELECT t_enrol(6, '2024-01-01 00:00+00')" >/dev/null
refused "UPDATE promotion_enrollments SET first_sale_at = '2024-02-01 00:00+00', first_sale_order_id = gen_random_uuid(), expires_at = '2024-03-01 00:00+00' WHERE user_id = sid(6)" "the promotion lasts at least exactly 14 days from the first paid sale"
refused "UPDATE promotion_enrollments SET expires_at = '2024-03-01 00:00+00' WHERE user_id = sid(6)" "the promotion window cannot change once it has started"
refused "UPDATE promotion_enrollments SET min_sales = 500 WHERE user_id = sid(6)" "the promotion rate and limit are fixed"
refused "UPDATE promotion_enrollments SET cap_cents = 900000 WHERE user_id = sid(6)" "the promotion rate and limit are fixed"
refused "UPDATE promotion_enrollments SET rate_bps = 100 WHERE user_id = sid(6)" "the promotion rate and limit are fixed"
refused "INSERT INTO promotion_enrollments(user_id, min_sales) VALUES (sid(21), 100)" "the promotion rate and limit are fixed"
refused "DELETE FROM promotion_enrollments WHERE user_id = sid(1)" "a promotion that has started cannot be deleted"
ok "nobody can move the start, lengthen the 14 days, or change the 15 sales, the \$3,000 or the rate of an enrollment"
$P -c "UPDATE promotion_enrollments SET status = 'revoked' WHERE user_id = sid(6)"
is "revoked" "SELECT t_sale(sid(6), sid(51), 100, '2024-01-20 00:00+00', '2024-01-21 00:00+00')" 800
refused "UPDATE promotion_enrollments SET status = 'active' WHERE user_id = sid(6)" "a revoked or expired promotion cannot be restarted"
ok "a withdrawn offer charges the regular fee and cannot be restarted"

# A fault in the offer never blocks a payment.
$P -c "SELECT t_enrol(9, '2024-01-01 00:00+00'); ALTER FUNCTION public.intro_promo_start_clock(uuid, timestamptz) RENAME TO t_broken" >/dev/null
is "payment goes through" "SELECT t_sale(sid(9), sid(51), 100, '2024-01-10 00:00+00') || '/' || (SELECT payment_status FROM orders WHERE id = (SELECT id FROM t_last))" "500/paid" 2>/dev/null
$P -c "ALTER FUNCTION public.t_broken(uuid, timestamptz) RENAME TO intro_promo_start_clock"
ok "when an offer step fails, the buyer's payment is still recorded as paid"

# What Seller Hub reads.
is "progress, seller 1" "SELECT (p->>'completed_sales') || ' of ' || (p->>'min_sales') || ', used ' || (p->>'used_cents') || ' of ' || (p->>'cap_cents') || ', open ' || (p->>'open') || ', first-sale rule ' || (p->>'first_sale_rule') FROM intro_promo_progress(sid(1), '2024-03-05 00:00+00') p" "17 of 15, used 51000 of 300000, open false, first-sale rule true"
$P -c "SELECT t_enrol(10, '2024-01-01 00:00+00')" >/dev/null
is "progress, waiting seller" "SELECT (p->>'completed_sales') || ' ' || (p->>'open') || ' ' || coalesce(p->>'first_sale_at', 'not started') FROM intro_promo_progress(sid(10), '2024-03-05 00:00+00') p" "0 true not started"
is "progress, earlier rule" "SELECT (p->>'first_sale_rule') || ' ' || (p->>'open') FROM intro_promo_progress(sid(41), '2024-03-05 00:00+00') p" "false false"
is "progress, nobody" "SELECT coalesce(intro_promo_progress(sid(45))::text, 'none')" none
ok "the progress answer gives paid sales, allowance used and whether the offer is open, by the same steps that set the fee"

# Browsers cannot reach any of it.
is "browser access" "SELECT string_agg(r || ':' || has_function_privilege(r, f, 'execute'), ' ' ORDER BY f, r) FROM unnest(ARRAY['anon','authenticated']) r, unnest(ARRAY['public.intro_promo_completed_sales(uuid,timestamptz)','public.intro_promo_open(uuid,timestamptz)','public.intro_promo_start_clock(uuid,timestamptz)','public.intro_promo_progress(uuid,timestamptz)']) f" "anon:false authenticated:false anon:false authenticated:false anon:false authenticated:false anon:false authenticated:false"
is "server access" "SELECT bool_and(has_function_privilege('service_role', f, 'execute')) FROM unnest(ARRAY['public.intro_promo_completed_sales(uuid,timestamptz)','public.intro_promo_open(uuid,timestamptz)','public.intro_promo_start_clock(uuid,timestamptz)','public.intro_promo_progress(uuid,timestamptz)']) f" t
ok "signed-out and signed-in browsers cannot run the four new steps even though the database hands new steps to them by default; the server can"

# Undo.
ROWS="SELECT md5((SELECT string_agg(id::text||':'||status||':'||rate_bps||':'||cap_cents||':'||used_cents||':'||reserved_cents||':'||coalesce(first_sale_at::text,'-')||':'||coalesce(expires_at::text,'-'), ',' ORDER BY id) FROM promotion_enrollments) || (SELECT string_agg(order_id::text||':'||status||':'||promo_cents||':'||commission_cents, ',' ORDER BY order_id) FROM promotion_order_usage) || (SELECT string_agg(id::text||':'||payment_status||':'||coalesce(commission_amount::text,'-'), ',' ORDER BY id) FROM orders) || (SELECT count(*) FROM promotion_enrollment_events))"
B=$(val "$ROWS"); $P -f "$HERE/rollback.sql"
hashes_live; [ "$(val "$ROWS")" = "$B" ] || { echo "undo changed a record"; exit 1; }
is "new steps gone" "SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('intro_promo_completed_sales','intro_promo_open','intro_promo_start_clock','intro_promo_progress')" 0
ok "undo puts back the exact live steps (hashes) and changes no enrollment, sale, fee or history line"
$P -f "$HERE/schema.sql"; $P -f "$HERE/schema.sql"
is "works after re-applying" "SELECT t_sale(sid(10), sid(51), 100, '2024-04-01 00:00+00') || ' ' || t_row(10)" "500 active rate=500 used=10000 held=0 first=2024-04-01 00:00 min_end=2024-04-15 00:00"
ok "applying it again (twice) is safe and the rules still hold"
echo "ALL PASS: $N checks"
