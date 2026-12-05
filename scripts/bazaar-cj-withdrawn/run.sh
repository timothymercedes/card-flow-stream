#!/usr/bin/env bash
# What a shopper is shown for a CJ product in each state, using the availability function exactly as it
# stands in the shared database today (copied verbatim, read-only) on a throwaway local Postgres.
# Never touches a real database.
set -uo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE PGOPTIONS DATABASE_URL SUPABASE_DB_URL || true
cd "$(dirname "$0")/../.."
D=$(mktemp -d); [ "$(id -u)" = 0 ] && chown 1000:1000 "$D"
as_pg(){ if [ "$(id -u)" = 0 ]; then setpriv --reuid=1000 --regid=1000 --clear-groups "$@"; else "$@"; fi; }
trap 'as_pg pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
as_pg initdb -D "$D/data" -U postgres -A trust >/dev/null
as_pg pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" start -w >/dev/null
q(){ psql -h "$D" -U postgres -d postgres -X -At -v ON_ERROR_STOP=1 -q "$@"; }
P=0; F=0; ok(){ if [ "$2" = "$3" ]; then echo "PASS  $1"; P=$((P+1)); else echo "FAIL  $1 (expected '$2', got '$3')"; F=$((F+1)); fi; }
q <<'SQL'
CREATE TABLE public.bazaar_stores(id uuid PRIMARY KEY, status text NOT NULL);
CREATE TABLE public.bazaar_products(id uuid PRIMARY KEY, store_id uuid NOT NULL, status text NOT NULL);
CREATE TABLE public.bazaar_product_variants(id uuid PRIMARY KEY, product_id uuid NOT NULL, sku text, options jsonb, price_cents integer NOT NULL, compare_at_cents integer, quantity integer NOT NULL, is_active boolean NOT NULL);
CREATE TABLE public.bazaar_suppliers(id uuid PRIMARY KEY, is_demo boolean NOT NULL DEFAULT false, stale_after_hours integer NOT NULL DEFAULT 24, delivery_min_days integer, delivery_max_days integer);
CREATE TABLE public.bazaar_supplier_product_links(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), variant_id uuid, supplier_id uuid, review_status text NOT NULL, sync_status text NOT NULL, last_synced_at timestamptz);
SQL
q -f scripts/bazaar-cj-withdrawn/live_availability_function.sql
q <<'SQL'
INSERT INTO bazaar_stores VALUES ('00000000-0000-4000-8000-0000000000a1','active');
INSERT INTO bazaar_suppliers(id) VALUES ('00000000-0000-4000-8000-0000000000b1');
INSERT INTO bazaar_products VALUES ('00000000-0000-4000-8000-0000000000c1','00000000-0000-4000-8000-0000000000a1','published');
INSERT INTO bazaar_product_variants VALUES ('00000000-0000-4000-8000-0000000000d1','00000000-0000-4000-8000-0000000000c1','s','{}',1500,null,9,true);
INSERT INTO bazaar_supplier_product_links(variant_id,supplier_id,review_status,sync_status,last_synced_at) VALUES ('00000000-0000-4000-8000-0000000000d1','00000000-0000-4000-8000-0000000000b1','approved','ok',now() - interval '2 hours');
SQL
see(){ q -c "select coalesce((select available::text||'/'||coalesce(reason,'-')||'/'||quantity from bazaar_public_variant_availability(array['00000000-0000-4000-8000-0000000000c1']::uuid[])),'not shown')"; }
L="update bazaar_supplier_product_links set"; V="update bazaar_product_variants set"
ok "checked 2 hours ago, approved, in stock: shopper can buy" "true/-/9" "$(see)"
q -c "$L last_synced_at = now() - interval '25 hours'"
ok "not re-checked for 25 hours (scan behind, or CJ down all day): shown as not available" "false/unverified/0" "$(see)"
q -c "$L last_synced_at = now() - interval '23 hours'"
ok "an outage shorter than the 24-hour limit leaves a good product on sale" "true/-/9" "$(see)"
q -c "$L review_status='rejected', sync_status='discontinued', last_synced_at=now()"; q -c "$V is_active=false, quantity=0"
ok "withdrawn option after the scan or checkout retired it: not available" "false/unavailable/0" "$(see)"
q -c "update bazaar_products set status='paused'"
ok "withdrawn product once paused: not shown to shoppers at all" "not shown" "$(see)"
q -c "update bazaar_products set status='published'"; q -c "$V is_active=true, quantity=9"
ok "even if an option were switched back on by mistake, a discontinued supplier record keeps it unavailable" "false/unavailable/0" "$(see)"
q -c "$L review_status='approved', sync_status='discontinued'"
ok "approved but discontinued (21 such records exist today): not available" "false/unavailable/0" "$(see)"
q -c "$L review_status='approved', sync_status='ok', last_synced_at=null"
ok "never checked: not available" "false/unverified/0" "$(see)"
q -c "$L last_synced_at=now()"; q -c "$V quantity=0"
ok "checked and out of stock: sold out" "false/sold_out/0" "$(see)"
q -c "$V quantity=9"; q -c "update bazaar_stores set status='paused'"
ok "store not open: nothing shown" "not shown" "$(see)"
echo "RESULT: $P passed, $F failed"; [ "$F" = 0 ]
