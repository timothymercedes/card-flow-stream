\set M '''00000000-0000-0000-0000-0000000000c1'''
SELECT as_user(:M);
UPDATE profiles SET seller_status='approved', verification_status='verified', id_status='verified', live_verified=true, creator_tier='partner', stripe_account_id='acct_FAKE', stripe_payouts_enabled=true,
  stripe_charges_enabled=true, balance_cents=999999, payout_hold=false, risk_flag=false, unpaid_strikes=0, selling_restricted_until=NULL, is_demo=true, public_id='HACK', streaming_badge='gold', total_stream_minutes=99999,
  tos_accepted=true, agreements_version='9', seller_agreement_version='9', current_streak=500 WHERE id=:M;
