set -euo pipefail
export PATH=/nix/store/g34jfcy2rxdyiikz77hvcl8a9z4bnvj2-postgresql-17.12/bin:$PATH
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE/schema.sql" "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
$P <<'SQL'
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.smart_scan_shipments(id uuid primary key,seller_id uuid,status text,original_path text,capture_mode text,tracking_number text);
CREATE TABLE public.smart_scan_orders(shipment_id uuid,order_id uuid);
CREATE TABLE public.orders(id uuid,seller_id uuid,payment_status text,status text,first_scan_at timestamptz,carrier_delivered_at timestamptz,tracking_number text,label_refund_status text);
INSERT INTO smart_scan_shipments VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','verified','retained-label','tracked','9300120845500133283573');
INSERT INTO orders VALUES ('c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','paid','processing',null,null,'9300120845500133283573',null);
INSERT INTO smart_scan_orders SELECT id,'c0000000-0000-4000-8000-000000000001'::uuid FROM smart_scan_shipments;
SQL
$P -f "$HERE/schema.sql"
$P <<'SQL'
DO $$ DECLARE p jsonb := jsonb_build_object('uploadId','e0000000-0000-4000-8000-000000000001','originalPath','b0000000-0000-4000-8000-000000000001/a0000000-0000-4000-8000-000000000001/package/e0000000-0000-4000-8000-000000000001/original-' || repeat('a',64) || '.jpg','buyerPath','b0000000-0000-4000-8000-000000000001/a0000000-0000-4000-8000-000000000001/package/e0000000-0000-4000-8000-000000000001/buyer-' || repeat('b',64) || '.jpg','originalSha256',repeat('a',64),'buyerSha256',repeat('b',64),'privacyConfirmed',true); BEGIN
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001',p); RAISE EXCEPTION 'wrong seller accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'unauthorized_shipment' THEN RAISE; END IF; END;
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','{}'); RAISE EXCEPTION 'bad metadata accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'invalid_package_photo' THEN RAISE; END IF; END;
 UPDATE orders SET first_scan_at=now();
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p); RAISE EXCEPTION 'carrier custody accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'already_in_carrier_custody_or_closed' THEN RAISE; END IF; END;
 UPDATE orders SET first_scan_at=null, tracking_number=null,label_refund_status='QUEUED';
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p); RAISE EXCEPTION 'refunded label accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'already_in_carrier_custody_or_closed' THEN RAISE; END IF; END;
 UPDATE orders SET tracking_number='wrong',label_refund_status=null;
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p); RAISE EXCEPTION 'replacement tracking accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'already_in_carrier_custody_or_closed' THEN RAISE; END IF; END;
 UPDATE orders SET tracking_number='9300120845500133283573';
 IF NOT smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p) THEN RAISE EXCEPTION 'seller failed'; END IF;
 IF smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',p) THEN RAISE EXCEPTION 'replay replaced evidence'; END IF;
 IF (SELECT original_path FROM smart_scan_shipments) <> 'retained-label' OR (SELECT status FROM orders) <> 'processing' THEN RAISE EXCEPTION 'existing evidence/order changed'; END IF;
 IF has_function_privilege('authenticated','smart_scan_attach_package_photo(uuid,uuid,jsonb)','execute') OR has_function_privilege('anon','smart_scan_attach_package_photo(uuid,uuid,jsonb)','execute') THEN RAISE EXCEPTION 'public execute allowed'; END IF;
 RAISE NOTICE 'ALL PASS: seller scope, invalid metadata, custody refusal, save, replay, retained label/order, service-only access';
END $$;
SQL

$P -c "UPDATE smart_scan_shipments SET package_photo=null; UPDATE orders SET first_scan_at=null;" >/dev/null
$P <<'SQL' > "$D/race.txt" 2>&1 &
BEGIN;
UPDATE orders SET first_scan_at=now();
\echo LOCKED
SELECT pg_sleep(1);
COMMIT;
SQL
RACE_PID=$!
for i in $(seq 1 100); do if grep -q LOCKED "$D/race.txt"; then break; fi; read -t 0.02 -N 0 || true; done
$P <<'SQL'
DO $$ BEGIN
 BEGIN PERFORM smart_scan_attach_package_photo('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','{}'); RAISE EXCEPTION 'race accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'already_in_carrier_custody_or_closed' THEN RAISE; END IF; END;
 RAISE NOTICE 'PASS concurrent carrier transaction commits before photo: photo waits and refuses';
END $$;
SQL
wait "$RACE_PID"
