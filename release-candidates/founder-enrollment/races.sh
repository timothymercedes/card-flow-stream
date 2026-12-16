#!/usr/bin/env bash
# 60 pending applications, a limit of 20 more, and the Owner approving all of them at once through 6 connections.
set -euo pipefail
P="$1"; D="$2"
$P -c "select mk_user('q' || g, et('2030-09-10 09:00')) from generate_series(1, 60) g; select founder_apply(uid('q' || g), keys('q' || g), '{}', 'race', 1, '{}', et('2030-11-10 10:00')) from generate_series(1, 60) g" >/dev/null
BASE=$($P -At -c "select count(*) from founders where removed_at is null")
$P -c "select founder_set_enrollment(uid('owner'), jsonb_build_object('enrollment_limit', $BASE + 20), 'race limit')" >/dev/null
for w in $(seq 0 5); do
  $P -At -c "select format('select founder_decide_application(%L, %L, ''approve'', ''race approve'', ''founder'', null, et(''2030-11-11 10:00''))->>''reason'';', uid('owner'), a.id) from founder_applications a join t_users u on u.id = a.user_id where u.name ~ '^q[0-9]+$' and (substr(u.name, 2)::int % 6) = $w" > "$D/ap-$w.sql"
done
for w in $(seq 0 5); do ($P -At -f "$D/ap-$w.sql" > "$D/ap-$w.out" 2>&1 &) ; done
while pgrep -f "ap-[0-9].sql" >/dev/null; do sleep 0.3; done
FULL=$(cat "$D"/ap-*.out | grep -c '^full$' || true)
$P -c "select ck('60 simultaneous approvals against 20 places: exactly 20 enrolled', (select count(*) from founders where removed_at is null) - $BASE, 20::bigint)" >/dev/null
$P -c "select ck('the other 40 are refused as full and stay pending', $FULL || '/' || (select count(*) from founder_applications a join t_users u on u.id = a.user_id where u.name ~ '^q[0-9]+\$' and a.status = 'pending'), '40/40')" >/dev/null
$P -c "select ck('founder numbers have no gap or repeat', (select count(distinct founder_no) = count(*) and max(founder_no) = count(*) from founders), true)" >/dev/null
$P -c "select ck('every referral code is different', (select count(distinct referral_code) = count(*) from founders), true)" >/dev/null
# the same member applying 8 times at once ends with one open application
$P -c "select mk_user('twice', et('2030-09-10 09:00'))" >/dev/null
for w in $(seq 1 8); do ($P -At -c "select founder_apply(uid('twice'), keys('twice'), '{}', 'race', 1, '{}', et('2030-11-12 10:00'))" > "$D/tw-$w.out" 2>&1 &); done
sleep 2
$P -c "select ck('eight simultaneous applications from one member leave exactly one', (select count(*) from founder_applications where user_id = uid('twice')), 1::bigint)" >/dev/null
