#!/usr/bin/env bash
# Rehearsal on a throwaway local Postgres. Touches no shared database.
set -euo pipefail
for d in /nix/store/*-postgresql-1[5-9]*/bin; do [ -x "$d/initdb" ] && { export PATH="$d:$PATH"; break; }; done
unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ "$(id -u)" = 0 ]; then
 W=$(mktemp -d); cp "$HERE"/*.sql "$HERE"/live-hash.txt "$HERE/run.sh" "$W/"; chown -R 1000:1000 "$W"; chmod 755 "$W"
 exec setpriv --reuid=1000 --regid=1000 --clear-groups bash "$W/run.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
P="psql -X -h $D -U postgres -d postgres -q -v ON_ERROR_STOP=1"
N=0; ok() { N=$((N+1)); echo "ok $N - $1"; }
# A statement that must be refused with exactly this message (a loose "any error" would pass on unrelated failures).
refused() { local out; if out=$($P -c "$1" 2>&1); then echo "NOT REFUSED: $1"; exit 1; fi; echo "$out" | grep -qF "ERROR:  $2" || { echo "wrong refusal for: $1"; echo "$out"; exit 1; }; }
val() { $P -Atc "$1"; }
HASH="SELECT md5(prosrc) FROM pg_proc WHERE proname='promotion_enrollments_activation_gate' AND pronamespace='public'::regnamespace"
$P <<'SQL'
CREATE TABLE public.promotion_enrollments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), program text NOT NULL DEFAULT 'intro_3pct', user_id uuid, linked_user_ids uuid[] NOT NULL DEFAULT '{}',
  identity_keys text[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'eligible', rate_bps integer NOT NULL DEFAULT 300, cap_cents bigint NOT NULL DEFAULT 300000, used_cents bigint NOT NULL DEFAULT 0,
  reserved_cents bigint NOT NULL DEFAULT 0, activated_at timestamptz, expires_at timestamptz, activated_by uuid, created_by uuid, note text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
-- Stand-in for the live eligibility step: a seller listed here does not qualify.
CREATE TABLE public.t_not_qualified(user_id uuid PRIMARY KEY);
CREATE FUNCTION public.intro_promo_eligibility(_user uuid, _linked uuid[]) RETURNS text[] LANGUAGE sql STABLE AS
$$ SELECT CASE WHEN EXISTS (SELECT 1 FROM public.t_not_qualified q WHERE q.user_id = _user) THEN ARRAY['has_prior_sales'] ELSE '{}'::text[] END $$;
CREATE FUNCTION sid(n int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
SQL
$P -f "$HERE/live-gate.sql"
$P -c "CREATE TRIGGER promotion_enrollments_activation_gate BEFORE INSERT OR UPDATE ON public.promotion_enrollments FOR EACH ROW EXECUTE FUNCTION public.promotion_enrollments_activation_gate()"
read -r _ LIVE < "$HERE/live-hash.txt"
[ "$(val "$HASH")" = "$LIVE" ] || { echo "the check differs from the live database"; exit 1; }
ok "the enrollment check used here is the one running live (hash)"
# An enrollment made at 3% while 3% was the rate, as on the live site before Dec 22 2026.
$P -c "INSERT INTO promotion_enrollments(id, user_id) VALUES ('99999999-0000-4000-8000-000000000001', sid(1))"
$P -c "ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 500"   # what migration 0281 did
refused "INSERT INTO promotion_enrollments(user_id) VALUES (sid(2))" "the promotion rate and limit are fixed"
ok "the fault is reproduced: with the 5% default no seller can be enrolled under the live check"
$P -f "$HERE/schema.sql"
[ "$(val "INSERT INTO promotion_enrollments(user_id) VALUES (sid(2)) RETURNING rate_bps")" = 500 ] || { echo "enrollment still refused"; exit 1; }
ok "after the change a new enrollment is accepted at 5%"
refused "INSERT INTO promotion_enrollments(user_id, rate_bps) VALUES (sid(3), 300)" "the promotion rate and limit are fixed"
refused "INSERT INTO promotion_enrollments(user_id, rate_bps) VALUES (sid(3), 0)" "the promotion rate and limit are fixed"
refused "INSERT INTO promotion_enrollments(user_id, rate_bps) VALUES (sid(3), 800)" "the promotion rate and limit are fixed"
ok "a new enrollment cannot be given any rate but the one in force (3%, 0% and 8% refused)"
refused "INSERT INTO promotion_enrollments(user_id, cap_cents) VALUES (sid(3), 500000)" "the promotion rate and limit are fixed"
ok "a new enrollment cannot be given another limit"
[ "$(val "UPDATE promotion_enrollments SET used_cents = 12000, reserved_cents = 3000, note = 'x' WHERE user_id = sid(1) RETURNING rate_bps")" = 300 ] || { echo "earlier enrollment not updatable"; exit 1; }
[ "$(val "UPDATE promotion_enrollments SET status = 'active', activated_at = '2027-01-01 00:00+00', expires_at = '2027-01-15 00:00+00' WHERE user_id = sid(1) RETURNING rate_bps")" = 300 ] || { echo "earlier enrollment not activated"; exit 1; }
ok "an enrollment made at 3% keeps 3% while its allowance is used and when it is activated"
refused "UPDATE promotion_enrollments SET rate_bps = 500 WHERE user_id = sid(1)" "the promotion rate and limit are fixed"
refused "UPDATE promotion_enrollments SET rate_bps = 300 WHERE user_id = sid(2)" "the promotion rate and limit are fixed"
refused "UPDATE promotion_enrollments SET cap_cents = 900000 WHERE user_id = sid(2)" "the promotion rate and limit are fixed"
ok "no enrollment's rate or limit can be changed afterwards, up or down"
refused "UPDATE promotion_enrollments SET status = 'active', activated_at = '2027-01-01 00:00+00', expires_at = '2027-02-01 00:00+00' WHERE user_id = sid(2)" "the promotion lasts exactly 14 days from its start"
refused "INSERT INTO promotion_enrollments(user_id, status, activated_at) VALUES (sid(4), 'active', '2027-01-01 00:00+00')" "the promotion lasts exactly 14 days from its start"
ok "the 14 days are still exact"
$P -c "INSERT INTO t_not_qualified VALUES (sid(5)); INSERT INTO promotion_enrollments(user_id) VALUES (sid(5))"
refused "UPDATE promotion_enrollments SET status = 'active', activated_at = '2027-01-01 00:00+00', expires_at = '2027-01-15 00:00+00' WHERE user_id = sid(5)" "promotion cannot start: has_prior_sales"
ok "a seller who does not qualify still cannot be started"
$P -c "UPDATE promotion_enrollments SET status = 'revoked' WHERE user_id = sid(1)"
refused "UPDATE promotion_enrollments SET status = 'active' WHERE user_id = sid(1)" "a revoked or expired promotion cannot be restarted"
ok "a revoked promotion still cannot be restarted"
[ "$(val "INSERT INTO promotion_enrollments(program, user_id, rate_bps, cap_cents) VALUES ('other', sid(6), 100, 1) RETURNING rate_bps")" = 100 ] || { echo "other program touched"; exit 1; }
ok "other programs are not touched"
# The tier switch-off (seller-rolling-tiers/recovery.sql) sets the default back to 3%: enrollments must then work at 3%.
$P -c "ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 300"
[ "$(val "INSERT INTO promotion_enrollments(user_id) VALUES (sid(7)) RETURNING rate_bps")" = 300 ] || { echo "switch-off enrollment refused"; exit 1; }
refused "INSERT INTO promotion_enrollments(user_id, rate_bps) VALUES (sid(8), 500)" "the promotion rate and limit are fixed"
[ "$(val "SELECT rate_bps FROM promotion_enrollments WHERE user_id = sid(2)")" = 500 ] || { echo "5% enrollment lost its rate"; exit 1; }
$P -c "ALTER TABLE public.promotion_enrollments ALTER COLUMN rate_bps SET DEFAULT 500"
ok "after the tier switch-off new enrollments are 3% again and a 5% enrollment keeps 5%"
ROWS="SELECT md5(string_agg(id::text||':'||rate_bps||':'||cap_cents||':'||status||':'||used_cents, ',' ORDER BY id)) FROM promotion_enrollments"
B=$(val "$ROWS"); $P -f "$HERE/rollback.sql"
[ "$(val "$HASH")" = "$LIVE" ] && [ "$(val "$ROWS")" = "$B" ] || { echo "rollback did not restore the live check or changed a record"; exit 1; }
ok "undo restores the exact live check and changes no record"
$P -f "$HERE/schema.sql"; $P -f "$HERE/schema.sql"
[ "$(val "INSERT INTO promotion_enrollments(user_id) VALUES (sid(9)) RETURNING rate_bps")" = 500 ] || { echo "re-apply failed"; exit 1; }
ok "applying it again is safe"
echo "ALL PASS: $N checks"
