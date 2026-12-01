-- Behaviour of the calculations as they are live today: sales tax is counted as earnings.
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('BEFORE: earnings wrongly include held tax (2310 = 1300 earnings + 1010 tax)', net_earnings_cents = 2310 AND available_cents = 2310) FROM compute_platform_available();
SELECT t('BEFORE: trend wrongly includes tax', (SELECT sum(net_cents) FROM admin_revenue_by_period('month')) = 2310);
RESET ROLE;
