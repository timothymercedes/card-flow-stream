SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('1 earnings exclude tax (1300)', net_earnings_cents = 1300) FROM compute_platform_available();
SELECT t('2 withdrawable excludes tax (1300)', available_cents = 1300) FROM compute_platform_available();
SELECT t('3 earnings + tax held = untouched ledger total (1300 + 1010 = 2310)',
  (SELECT net_earnings_cents FROM compute_platform_available()) + (SELECT sum(all_time_held_cents) FROM admin_sales_tax_summary() WHERE environment = 'production') = 2310);
SELECT t('4 refund/dispute losses still reduce earnings', (SELECT sum(losses_cents) FROM admin_revenue_by_period('month')) = -200);
SELECT t('5 trend: November gross 1500, losses -200, net 1300', gross_cents = 1500 AND losses_cents = -200 AND net_cents = 1300)
  FROM admin_revenue_by_period('month') WHERE bucket_start = '2026-11-01';
SELECT t('6 trend: a tax-only month shows no revenue', NOT EXISTS (SELECT 1 FROM admin_revenue_by_period('month') WHERE bucket_start = '2026-10-01'));
SELECT t('7 withdrawing 1 cent more than earnings is refused (tax cannot be withdrawn)', denied($$SELECT request_platform_payout(1301, 'platform_bank')$$, 'exceeds available'));
SELECT t('8 Marketplace tax: collected 800, refunded 0, held 800', collected_cents = 800 AND refunded_cents = 0 AND held_cents = 800 AND environment = 'production') FROM admin_sales_tax_summary() WHERE division = 'marketplace';
SELECT t('9 Live tax: collected 300, refunded 300, held 0', collected_cents = 300 AND refunded_cents = 300 AND held_cents = 0) FROM admin_sales_tax_summary() WHERE division = 'live';
SELECT t('10 PB Store tax kept on its own line (150)', held_cents = 150) FROM admin_sales_tax_summary() WHERE division = 'pb_store';
SELECT t('11 tax entry without an order is reported, not hidden (60)', held_cents = 60) FROM admin_sales_tax_summary() WHERE division = 'unassigned';
SELECT t('12 PB Bazaar: test-mode line from its own orders only (214, 2 paid; canceled/unpaid ignored)', held_cents = 214 AND entry_count = 2 AND environment = 'sandbox') FROM admin_sales_tax_summary() WHERE division = 'pb_bazaar';
SELECT t('13 PB Bazaar tax never enters platform earnings or the withdrawable balance', net_earnings_cents = 1300 AND available_cents = 1300) FROM compute_platform_available();
SELECT t('14 period filter: nothing collected for Marketplace after Nov 15, all-time held still 800', collected_cents = 0 AND held_cents = 0 AND all_time_held_cents = 800) FROM admin_sales_tax_summary('2026-11-15') WHERE division = 'marketplace';
SELECT t('15 period filter: Live refund inside the window shows as -300 for that window', refunded_cents = 300 AND held_cents = -300 AND all_time_held_cents = 0) FROM admin_sales_tax_summary('2026-11-22') WHERE division = 'live';

-- Access: owner only.
SET test.uid = '00000000-0000-4000-8000-0000000000ad';
SELECT t('16 an admin (not owner) cannot read the tax report', denied($$SELECT * FROM admin_sales_tax_summary()$$, 'owner role required'));
SELECT t('17 an admin cannot read the withdrawable balance', denied($$SELECT * FROM compute_platform_available()$$, 'owner role required'));
SET test.uid = '';
SELECT t('18 a signed-in member with no role cannot read the tax report', denied($$SELECT * FROM admin_sales_tax_summary()$$, 'owner role required'));
RESET ROLE; SET ROLE anon;
SELECT t('19 a signed-out visitor cannot call the tax report at all', denied($$SELECT * FROM admin_sales_tax_summary()$$, 'permission denied'));
SELECT t('20 a signed-out visitor cannot call the tax helper', denied($$SELECT platform_revenue_kind_is_tax('sales_tax_collected')$$, 'permission denied'));
RESET ROLE;

-- Withdrawals and later tax movement (inside a transaction that is thrown away).
BEGIN;
SET LOCAL ROLE authenticated; SET LOCAL test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('21 withdrawing exactly the earnings is allowed', (request_platform_payout(1300, 'platform_bank')).amount_cents = 1300);
SELECT t('22 after that, nothing is withdrawable while 1010 tax is still held', available_cents = 0 AND payouts_pending_cents = 1300) FROM compute_platform_available();
SELECT t('23 any further withdrawal is refused', denied($$SELECT request_platform_payout(1, 'platform_bank')$$, 'exceeds available'));
RESET ROLE;
INSERT INTO public.platform_revenue (kind, amount_cents, order_id) VALUES ('sales_tax_collected', 500000, '20000000-0000-4000-8000-000000000001');
SET LOCAL ROLE authenticated;
SELECT t('24 new tax collected (5,000.00) does not create withdrawable money', available_cents = 0 AND net_earnings_cents = 1300) FROM compute_platform_available();
RESET ROLE;
INSERT INTO public.platform_revenue (kind, amount_cents, order_id) VALUES ('sales_tax_refund', -900000, '20000000-0000-4000-8000-000000000001');
UPDATE public.platform_payouts SET status = 'completed';
SET LOCAL ROLE authenticated;
SELECT t('25 a large tax refund does not reduce earnings or go negative', net_earnings_cents = 1300 AND available_cents = 0 AND payouts_completed_cents = 1300) FROM compute_platform_available();
ROLLBACK;
