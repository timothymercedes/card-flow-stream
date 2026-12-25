#!/usr/bin/env bash
# Seller return addresses: rehearsal on a throwaway local Postgres built from the structure-only copy of the
# live database. The shared database is never contacted.
set -euo pipefail
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSERVICE DATABASE_URL SUPABASE_DB_URL || true
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then W=$(mktemp -d); cp -r "$HERE" "$W/seller-return-addresses"; cp -r "$HERE/../unpaid-win-recovery" "$W/"; cp -r "$HERE/../security-order-addresses" "$W/"; chown -R nobody "$W"; exec setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME="$W" bash "$W/seller-return-addresses/run.sh"; fi
export PATH="$(dirname "$(readlink -f "$(command -v initdb)")"):$PATH"
cd "$HERE"; D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null; pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
Q="psql -X -h $D -U postgres -d postgres -q"; P="$Q -v ON_ERROR_STOP=1"; B=../security-order-addresses
$P -f $B/harness-pre.sql
gunzip -c $B/snapshot-tables.sql.gz > "$D/tables.sql"; gunzip -c $B/snapshot-functions.sql.gz > "$D/functions.sql"
for pass in 1 2; do $Q -f "$D/tables.sql" >/dev/null 2>&1 || true; PGOPTIONS='-c check_function_bodies=off' $Q -f "$D/functions.sql" >/dev/null 2>&1 || true; done
$P -f $B/snapshot-orders-rules.sql; $P -f $B/harness-post.sql
$P -f ../unpaid-win-recovery/setup.sql
$P -f schema.sql; $P -f schema.sql
S=00000000-0000-0000-0000-0000000000a1; BUY=00000000-0000-0000-0000-0000000000b1; O=00000000-0000-0000-0000-000000000101
$P -c "insert into seller_return_addresses (id,user_id,label,name,street1,city,state,zip,is_default,validated_at) values ('00000000-0000-0000-0000-00000000aa01','$S','Home','Seller One','1 Main St','Buffalo','NY','14201',true,now()), ('00000000-0000-0000-0000-00000000aa02','$S','Shop','Seller One','9 Shop Rd','Buffalo','NY','14202',false,now())"
$P -c "insert into shipment_address_records (order_id,sender_id,return_address_id,kind,provider,provider_shipment_id,from_address,to_address) values ('$O','$S','00000000-0000-0000-0000-00000000aa01','envelope','easypost','shp_1','{\"street1\":\"1 Main St\",\"zip\":\"14201\"}','{\"street1\":\"1 St\",\"zip\":\"14201\"}')"
t() { $P -c "select t('$1', '$2', \$\$$3\$\$, '$4')" >/dev/null; }
t 'seller reads own return addresses' "$S" "select count(*)::text from seller_return_addresses" '2'
t 'another member reads none' "$BUY" "select count(*)::text from seller_return_addresses" '0'
t 'guest cannot read return addresses' anon "select count(*)::text from seller_return_addresses" 'ERROR: permission denied%'
t 'browser cannot add an address' "$S" "insert into seller_return_addresses (user_id,name,street1,city,state,zip) values ('$S','x','x','x','NY','1') returning 'added'" 'ERROR: permission denied%'
t 'browser cannot mark an address validated' "$S" "update seller_return_addresses set validated_at = now() returning 'changed'" 'ERROR: permission denied%'
t 'browser cannot delete an address' "$S" "delete from seller_return_addresses returning 'gone'" 'ERROR: permission denied%'
t 'seller reads own shipment address record' "$S" "select from_address->>'street1' from shipment_address_records where order_id = '$O'" '1 Main St'
t 'buyer cannot read the record' "$BUY" "select count(*)::text from shipment_address_records" '0'
t 'guest cannot read the record' anon "select count(*)::text from shipment_address_records" 'ERROR: permission denied%'
t 'browser cannot write a record' "$S" "insert into shipment_address_records (order_id,sender_id,kind,provider,from_address,to_address) values ('$O','$S','package','easypost','{}','{}') returning 'added'" 'ERROR: permission denied%'
check() { local got; got=$( { $Q -At -c "$2" 2>&1 || true; } | head -n 1); $P -c "insert into t_results (name, ok, got) values ('$1', \$g\$$got\$g\$ like '$3', \$g\$$got\$g\$)" >/dev/null; }
check 'a second default for one seller is refused' "update seller_return_addresses set is_default = true where id = '00000000-0000-0000-0000-00000000aa02'" 'ERROR:%seller_return_addresses_one_default%'
check 'record cannot be edited, even by the server' "update shipment_address_records set from_address = '{}'" 'ERROR:%permanent%'
check 'record cannot be deleted, even by the server' "delete from shipment_address_records" 'ERROR:%permanent%'
check 'a record needs an order or a trade' "insert into shipment_address_records (sender_id,kind,provider,from_address,to_address) values ('$S','package','easypost','{}','{}')" 'ERROR:%check constraint%'
check 'changing the saved address leaves the record' "update seller_return_addresses set street1 = '77 New St' where id = '00000000-0000-0000-0000-00000000aa01'; select from_address->>'street1' from shipment_address_records where order_id = '$O'" '1 Main St'
$P -f recovery.sql
t 'after switch-off browsers read nothing' "$S" "select count(*)::text from seller_return_addresses" 'ERROR: permission denied%'
check 'switch-off keeps every address' "select count(*) from seller_return_addresses" '2'
check 'switch-off keeps every record' "select count(*) from shipment_address_records" '1'
$P -At -c "select case when ok then 'PASS ' else 'FAIL ' end || lpad(n::text,3) || ' ' || name || ' [' || coalesce(got,'') || ']' from t_results order by n"
$P -At -c "select case when count(*) filter(where not ok)=0 then 'ALL ' || count(*) || ' CHECKS PASSED' else 'FAILED' end from t_results"
$P -At -c "select count(*) filter(where not ok)=0 from t_results" | grep -qx t
