#!/usr/bin/env bash
# Builds the production-compatible port of the Team Testing database work and proves it.
#   before = this draft's structure (Team Testing's own baseline, which was taken from this draft)
#   after  = before + the selected Team Testing files, test-only parts left out (see classification.tsv)
#   delta  = static SQL (final bodies only) that turns before into after; checked by applying it to a
#            third copy and comparing every object. Touches nothing but its own temporary folder.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
S=/tmp/cross-project/project-welcome-workshop-1aa8e28a87a94c25aaa111d148703926/drizzle/migrations
OUT=/tmp/consol/port
PGBIN=$(ls -d /nix/store/*-postgresql-1*/bin 2>/dev/null | head -1 || true); [ -z "$PGBIN" ] || export PATH="$PGBIN:$PATH"
if [ -z "${PLATFORM_SQL:-}" ]; then
  rm -rf $OUT; mkdir -p $OUT
  W=$(mktemp -d); mkdir "$W/m"; cp $S/*.sql "$W/m/"; cp "$HERE"/port.sh "$HERE"/choose.py "$HERE"/delta.py "$HERE"/data.sql "$W/"
  pg_dump -s --no-owner -n auth -n storage -d "$DATABASE_URL" 2>/dev/null | grep -v '^\\' | grep -v 'sandbox_exec' > "$W/platform.sql"
  python3 "$HERE/delta.py" --export-access "$DATABASE_URL" > "$W/draft-access.sql" || exit 1
  python3 "$HERE/delta.py" --inventory "$DATABASE_URL" > $OUT/inv-draft.txt || exit 1
  chown -R 1000:1000 "$W" $OUT; chmod 755 "$W"
  exec setpriv --reuid=1000 --regid=1000 --clear-groups env -u DATABASE_URL -u SUPABASE_DB_URL -u PGHOST -u PGPORT -u PGUSER -u PGPASSWORD -u PGDATABASE -u PGSSLMODE -u PGSERVICE -u PGSERVICEFILE -u PGPASSFILE \
    HOME="$W" PLATFORM_SQL="$W/platform.sql" MIG="$W/m" W="$W" bash "$W/port.sh"
fi
D=$(mktemp -d); trap 'pg_ctl -D "$D/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
initdb -D "$D/data" -U postgres -A trust >/dev/null
pg_ctl -D "$D/data" -o "-k $D -c listen_addresses=''" -l "$D/log" -w start >/dev/null
export PGHOST="$D" PGUSER=postgres
P() { psql -d "${DB:-before}" -X -q "$@"; }
psql -d postgres -X -q -c "CREATE DATABASE before"
P -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE authenticator NOINHERIT LOGIN;
CREATE ROLE supabase_admin SUPERUSER; CREATE ROLE supabase_auth_admin NOLOGIN; CREATE ROLE supabase_storage_admin NOLOGIN; CREATE ROLE dashboard_user NOLOGIN;
GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA extensions; GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role;
CREATE PUBLICATION supabase_realtime;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
SQL
P -f "$PLATFORM_SQL" >"$D/platform.log" 2>&1 || true
for f in $(ls "$MIG" | sort); do n=${f%%_*}; [ "$n" -lt 12 ] || continue
  P -v ON_ERROR_STOP=1 -1 -f "$MIG/$f" >"$D/out.log" 2>&1 || { echo "BASELINE FAILED $f"; grep -m2 -A3 ERROR "$D/out.log"; exit 1; }
done
# The Team Testing baseline rewrote some access rules for a fresh backend. Replace them with this draft's real ones,
# so every change is rehearsed against what the app actually has.
python3 "$W/delta.py" --drop-policies before > "$D/drop.sql"; P -v ON_ERROR_STOP=1 -1 -f "$D/drop.sql" || exit 1
P -v ON_ERROR_STOP=1 -1 -f "$W/draft-access.sql" >"$D/out.log" 2>&1 || { echo "DRAFT ACCESS RULES FAILED"; grep -m2 -A3 ERROR "$D/out.log"; exit 1; }
python3 "$W/delta.py" --inventory before > $OUT/inv-before.txt
if diff $OUT/inv-before.txt $OUT/inv-draft.txt > $OUT/base-diff.txt; then echo "BASE: identical to this draft's structure ($(wc -l < $OUT/inv-draft.txt) objects)"; else echo "BASE DIFFERS from the draft: $(grep -c '^[<>]' $OUT/base-diff.txt) lines"; grep '^[<>]' $OUT/base-diff.txt | head -20 | cut -c1-200; fi
psql -d postgres -X -q -c "CREATE DATABASE after TEMPLATE before" -c "CREATE DATABASE proof TEMPLATE before"
python3 "$W/choose.py" "$MIG" "$W/sel" > $OUT/selection.txt || exit 1
for f in $(ls "$W/sel" | sort); do
  if DB=after P -v ON_ERROR_STOP=1 -1 -f "$W/sel/$f" >"$D/out.log" 2>&1; then echo "applied  $f"; else echo "FAILED   $f"; grep -m2 -A3 "ERROR" "$D/out.log" | cut -c1-500; fi
done | tee $OUT/apply.txt
python3 "$W/delta.py" > $OUT/delta.sql 2> $OUT/delta-notes.txt || { echo "DELTA FAILED"; tail -5 $OUT/delta-notes.txt; exit 1; }
cat "$W/data.sql" >> $OUT/delta.sql
if DB=proof P -v ON_ERROR_STOP=1 -1 -f $OUT/delta.sql >"$D/out.log" 2>&1; then echo "delta applies in one transaction"; else echo "DELTA DOES NOT APPLY"; grep -m3 -B2 -A6 "ERROR" "$D/out.log" | cut -c1-700; fi
python3 "$W/delta.py" --inventory after > $OUT/inv-after.txt; python3 "$W/delta.py" --inventory proof > $OUT/inv-proof.txt
if diff $OUT/inv-after.txt $OUT/inv-proof.txt > $OUT/proof-diff.txt; then echo "PROOF: delta reproduces the selected Team Testing state exactly ($(wc -l < $OUT/inv-after.txt) objects)"; else echo "PROOF DIFFERS: $(wc -l < $OUT/proof-diff.txt) lines"; head -40 $OUT/proof-diff.txt | cut -c1-240; fi
python3 "$W/delta.py" --reverse > $OUT/recovery.sql 2> $OUT/recovery-notes.txt
if DB=proof P -v ON_ERROR_STOP=1 -1 -f $OUT/recovery.sql >"$D/out.log" 2>&1; then python3 "$W/delta.py" --verify-reverse | tail -12; else echo "SWITCH-OFF DOES NOT APPLY"; grep -m3 -B2 -A6 "ERROR" "$D/out.log" | cut -c1-700; fi
pg_dump -s --no-owner -d after 2>/dev/null > $OUT/after-schema.sql
