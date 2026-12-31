#!/usr/bin/env bash
# Eight connections do the same thing at the same moment. Exactly one may take effect.
set -euo pipefail
P="$1"; D="$2"
burst() { local name="$1" sql="$2"; for w in 1 2 3 4 5 6 7 8; do $P -At -c "${sql//@W/$w}" > "$D/$name-$w.out" 2>&1 & done; wait; }
$P -c "select mk_req('r1', 's1', 7000, now() + interval '1 day'), mk_req('r2', 's2', 7000, now() + interval '1 day')" >/dev/null
burst attach "select attach('r1', 's1', 'standard', 'wf-2', 105, 6895)->>'recorded'"
$P -c "select ck('8 simultaneous confirmations: one fee record', (select count(*) from withdrawal_fee_charges where payout_request_id = req('r1')), 1::bigint)" >/dev/null
$P -c "select ck('8 simultaneous confirmations: exactly one says recorded', $(cat "$D"/attach-*.out | grep -c '^true$' || true), 1)" >/dev/null
burst paid "select settle('r1', 'paid', 'po_r1')->>'fee'"
$P -c "select ck('8 simultaneous paid notices: the fee is counted once', (select count(*) || ':' || sum(amount_cents) from payout_fee_reserve_ledger where payout_request_id = req('r1') and kind = 'fee_collected'), '1:105')" >/dev/null
burst ret "select settle('r1', 'returned', 'ret_r1_@W')->>'cents'"
$P -c "select ck('8 simultaneous return notices with different ids: the fee goes back once', (select count(*) || ':' || sum(amount_cents) from payout_fee_reserve_ledger where payout_request_id = req('r1') and kind = 'fee_refunded'), '1:-105')" >/dev/null
$P -c "select attach('r2', 's2', 'standard', 'wf-2', 105, 6895)" >/dev/null
for w in 1 2 3 4; do $P -At -c "select settle('r2', 'paid', 'po_r2')->>'fee'" > "$D/mix-p$w.out" 2>&1 & $P -At -c "select settle('r2', 'failed', 'po_r2')->>'fee'" > "$D/mix-f$w.out" 2>&1 & done
wait
$P -c "select ck('paid and failed notices racing: the seller is never left charged for a failed payout, and never charged twice', (select (collected_cents - refunded_cents in (0, 105))::text || ':' || (select count(*) <= 1 from payout_fee_reserve_ledger where payout_request_id = req('r2') and kind = 'fee_collected') from withdrawal_fee_charges where payout_request_id = req('r2')), 'true:true')" >/dev/null
burst cost "select cost('provider_instant_payout', 50, '2031-03', 'txn_race')"
$P -c "select ck('8 simultaneous copies of one Stripe charge: recorded once', (select count(*) from payout_fee_reserve_ledger where provider_ref = 'txn_race'), 1::bigint)" >/dev/null
burst acc "select accrue(200, '2031-03', 's3')"
$P -c "select ck('8 simultaneous withdrawals in one month: one expected account charge', (select count(*) from payout_fee_reserve_ledger where kind = 'liability_accrued' and period = '2031-03' and seller_id = uid('s3')), 1::bigint)" >/dev/null
$P -c "select ck('after the races the fee records and the reserve still agree', svc(\$\$select payout_reserve_integrity('live')->>'balanced'\$\$) || '/' || svc(\$\$select payout_reserve_integrity('live')->>'double_collected'\$\$), 'true/0')" >/dev/null
