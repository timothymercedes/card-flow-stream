-- Today's behaviour, confirmed on the same stubs before the change.
SELECT t('B1 today nothing records a label cost: the function the app calls does not exist',
  NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'record_label_purchase'));
SELECT t('B2 today a label cost written on the order row is readable by the seller and the buyer (the leak this change closes)',
  has_column_privilege('authenticated', 'public.orders', 'label_cost_cents', 'SELECT'));
SET ROLE authenticated; SET test.uid = '00000000-0000-4000-8000-0000000000aa';
SELECT t('B3 withdrawable balance before: 1000', available_cents = 1000) FROM compute_platform_available();
RESET ROLE;
