#!/usr/bin/env bash
# 1,100 verified people try to join at the same time through 10 connections. Exactly 1,000 may get a number.
set -euo pipefail
P="$1"; D="$2"
$P -c "select mk_user('j' || g, et('2030-10-10 09:00')) from generate_series(1, 1100) g" >/dev/null
for w in $(seq 0 9); do
  $P -At -c "select format('select founder_join(%L, keys(%L), ''{}'', 1, ''{}'', et(''2030-10-15 12:00''))->>''reason'';', id, name) from t_users where name ~ '^j[0-9]+$' and (substr(name, 2)::int % 10) = $w" > "$D/join-$w.sql"
done
for w in $(seq 0 9); do ($P -At -f "$D/join-$w.sql" > "$D/join-$w.out" 2>&1 &) ; done
while pgrep -f "join-[0-9].sql" >/dev/null; do sleep 0.3; done
FULL=$(cat "$D"/join-*.out | grep -c '^full$' || true)
$P -c "select ck('1,100 simultaneous joins: exactly 1,000 founders', (select count(*) from founders), 1000::bigint)" >/dev/null
$P -c "select ck('numbers are exactly 1 to 1,000 with no gap or repeat', (select count(distinct founder_no) = 1000 and min(founder_no) = 1 and max(founder_no) = 1000 from founders), true)" >/dev/null
$P -c "select ck('the other 100 are told the campaign is full', $FULL, 100)" >/dev/null
$P -c "select ck('Diamond is 1-100, Gold 101-500, Silver 501-1000', (select string_agg(tier || ':' || n || ':' || lo || '-' || hi, ' ' order by lo) from (select tier, count(*) n, min(founder_no) lo, max(founder_no) hi from founders group by tier) x), 'diamond:100:1-100 gold:400:101-500 silver:500:501-1000')" >/dev/null
$P -c "select ck('spins recorded 3 / 2 / 1 and not usable', (select string_agg(distinct tier || ':' || spins_granted, ' ' order by tier || ':' || spins_granted) from founders) || ' ' || (select spins_enabled from founder_program_settings), 'diamond:3 gold:2 silver:1 false')" >/dev/null
$P -c "select ck('every code is different', (select count(distinct referral_code) from founders), 1000::bigint)" >/dev/null
$P -c "select ck('number 1,001 is refused afterwards too', founder_join(mk_user('late', et('2030-10-10 09:00')), keys('late'), '{}', 1, '{}', et('2030-10-16 12:00'))->>'reason', 'full')" >/dev/null
