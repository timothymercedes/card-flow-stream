-- PRODUCTION SWITCH-OFF for real Local Pickup payments and paid ID checks. Keeps every checkout, payment, refund,
-- ID check and history row. After this: no new real pickup checkout and no new paid ID check can start, and the Owner
-- controls cannot reopen them until recovery-undo.sql is run. Pickups already paid still complete, hand over and
-- refund normally, and an ID check a member already finished is still recorded.
UPDATE public.pickup_payment_release SET live_payments_enabled = false, paid_id_checks_enabled = false, updated_by = NULL, updated_at = now() WHERE id = true;
INSERT INTO public.pickup_payment_release_history(what, value, note, changed_by) VALUES
  ('payments', 'off', 'Closed by recovery.sql (production switch-off)', '00000000-0000-0000-0000-000000000000'),
  ('id_checks', 'off', 'Closed by recovery.sql (production switch-off)', '00000000-0000-0000-0000-000000000000');
REVOKE EXECUTE ON FUNCTION public.owner_set_pickup_release(text, boolean, text) FROM authenticated;
