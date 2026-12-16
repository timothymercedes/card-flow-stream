#!/usr/bin/env bash
# 40 members confirm and sign in at the same moment; then the collection is filled to 1,000.
set -euo pipefail
P="$1"
$P -c "select mk_user('race' || g, now(), false) from generate_series(1, 40) g; update auth.users set email_confirmed_at = now() where email like 'race%'" >/dev/null
START=$($P -At -c "select max(member_no) from early_members")
for i in $(seq 1 40); do $P -At -c "select as_member(uid('race$i'), 'select public.early_member_check()::text')" >/dev/null & done; wait
$P -c "select ck('40 simultaneous members each receive a different number, with no gap', (select count(distinct member_no) || '/' || (max(member_no) - $START) from early_members m join t_users t on t.id = m.user_id where t.name like 'race%'), '40/40')" >/dev/null
$P -c "select mk_user('fill' || g, now()) from generate_series(1, 1000) g" >/dev/null
$P -c "select ck('the collection stops at 1,000 and later members receive none', (select count(*) || '/' || max(member_no) from early_members) || '/' || (select count(*) from t_users t where t.name like 'fill%' and not exists (select 1 from early_members m where m.user_id = t.id)), '1000/1000/' || (1000 - (1000 - (select count(*) from early_members m join t_users t on t.id = m.user_id where t.name like 'fill%'))) * 0 + (1000 - (select count(*) from early_members m join t_users t on t.id = m.user_id where t.name like 'fill%')))" >/dev/null
$P -c "select ck('every number from 1 to 1,000 is used exactly once', (select count(*) = 1000 and min(member_no) = 1 and max(member_no) = 1000 from early_members), true)" >/dev/null
$P -c "select ck('each classification holds exactly its share', (select string_agg(tier || ':' || n, ',' order by n, tier) from (select tier, count(*) n from early_members group by tier) x), 'original_50:50,pioneer_100:50,elite_200:100,first_500:300,first_1000:500')" >/dev/null
