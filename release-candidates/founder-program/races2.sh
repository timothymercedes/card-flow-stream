#!/usr/bin/env bash
# Simultaneous events: the same payment recorded 8 times, one person claimed by 8 founders, 8 sales racing for the last
# dollar under the monthly limit, 6 withdrawals racing for one balance.
set -euo pipefail
P="$1"; D="$2"
par() { local n=$1 f=$2; for i in $(seq 1 $n); do ($P -At -f "$D/$f-$i.sql" > "$D/$f-$i.out" 2>&1 &); done; while pgrep -f "$D/$f-[0-9]*.sql" >/dev/null; do sleep 0.2; done; }
# 1. one payment, eight simultaneous recordings
$P >/dev/null <<'E'
select mk_ref('rs1', fno(301), et('2030-10-16 12:00'));
alter table orders disable trigger zzzzz_founder_order_event;
select sale('race1', uid('p20'), uid('rs1'), 100, 5.00, et('2030-10-20 10:00'));
alter table orders enable trigger zzzzz_founder_order_event;
E
for i in $(seq 1 8); do echo "select founder_record_sale(o('race1'));" > "$D/rec-$i.sql"; done; par 8 rec
$P -c "select ck('one payment recorded 8 times at once: one sale record, one ledger line, 37 cents (Gold)', (select count(*) from founder_sale_allocations where order_id = o('race1')) || '/' || lines(o('race1')) || '/' || bal(fno(301), 'pending'), '1/1/37')" >/dev/null
# 2. one new member, eight founders' codes at once
$P -c "select mk_user('contested', et('2030-10-16 09:00'))" >/dev/null
for i in $(seq 1 8); do echo "select founder_attribute(uid('contested'), code($((310 + i))), keys('contested'), '{}', et('2030-10-16 12:00'))->>'ok';" > "$D/att-$i.sql"; done; par 8 att
WON=$(cat "$D"/att-*.out | grep -c '^true$' || true)
$P -c "select ck('one member claimed by 8 founders at once: exactly one referral', (select count(*) from founder_referrals where referred_user_id = uid('contested')) || '/' || $WON, '1/1')" >/dev/null
# 3. eight sales at once with only $1.00 left under the limit
$P >/dev/null <<'E'
select mk_ref('rs3', fno(302), et('2030-10-16 12:00'));
select sale('race3big', uid('p21'), uid('rs3'), 133066.80, 6653.34, et('2030-10-20 10:00'));
E
for i in $(seq 1 8); do echo "select sale('race3-$i', uid('p21'), uid('rs3'), 100, 5.00, et('2030-10-21 10:00'));" > "$D/cap-$i.sql"; done; par 8 cap
$P -c "select ck('8 sales racing for the last \$1.00 under the limit: the month ends at exactly \$500.00, the other \$1.96 is company savings', founder_month_earned(fno(302), '2030-10-01') || '/' || csrc(fno(302), 'over_cap') || '/' || bal(fno(302), 'pending'), '50000/196/50000')" >/dev/null
# 4. six withdrawals racing for one $30.00 balance
$P >/dev/null <<'E'
select mk_ref('rs4', fno(303), et('2030-10-16 12:00'));
select sale('race4', uid('p22'), uid('rs4'), 8000, 400.00, et('2030-10-20 10:00')); update orders set delivered_at = et('2030-10-21 10:00') where id = o('race4');
select founder_release_due(et('2030-11-21 10:00'));
update founders set identity_verified_at = now(), tax_status = 'verified', payout_verified_at = now() where user_id = fno(303);
E
for i in $(seq 1 6); do echo "select founder_request_withdrawal(fno(303), 2500, 'race-wd-$i', true)->>'ok';" > "$D/wd-$i.sql"; done; par 6 wd
OKS=$(cat "$D"/wd-*.out | grep -c '^true$' || true)
$P -c "select ck('6 withdrawals of \$25.00 racing for \$30.00: exactly one goes through', $OKS || '/' || bal(fno(303), 'processing') || '/' || bal(fno(303), 'available'), '1/2500/500')" >/dev/null
$P -c "select ck('the books still agree after the races', founder_integrity()->>'balanced', 'true')" >/dev/null
