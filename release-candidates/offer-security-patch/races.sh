# Simultaneous actions: the seller tries to edit an offer at the same moment it is being accepted.
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE IF NOT EXISTS public.race_out(k text, v text); GRANT ALL ON public.race_out TO authenticated, service_role, anon;
SET session_replication_role = replica;
INSERT INTO public.offers(id, listing_id, buyer_id, buyer_username, seller_id, amount, status, expires_at) VALUES ('00000000-0000-0000-0000-00000000b201','00000000-0000-0000-0000-000000000b01','00000000-0000-0000-0000-000000000006','buyerx','00000000-0000-0000-0000-000000000005',70,'pending',now() + interval '6 hours');" >/dev/null
J="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000005\"}'; set role authenticated;"
( $M -c "$J select public.accept_listing_offer('00000000-0000-0000-0000-00000000b201');" >/dev/null 2>&1 ) &
( $M -c "$J update public.offers set amount = 999 where id = '00000000-0000-0000-0000-00000000b201';" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.1 editing an offer while it is being accepted never changes the accepted amount', 'service_role', NULL, \$q\$SELECT status || '|' || amount::int FROM public.offers WHERE id = '00000000-0000-0000-0000-00000000b201'\$q\$, 'accepted|70');" >/dev/null

# Two Draw presses at the same moment (the timer and the button): exactly one winner, drawn once.
( $M -c "$J select public.draw_giveaway_winner('00000000-0000-0000-0000-0000000e0b05');" >/dev/null 2>&1 ) &
( $M -c "$J select public.draw_giveaway_winner('00000000-0000-0000-0000-0000000e0b05');" >/dev/null 2>&1 ) &
( $M -c "$J update public.giveaways set winner_id = '00000000-0000-0000-0000-000000000008' where id = '00000000-0000-0000-0000-0000000e0b05';" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.2 two simultaneous draws and a simultaneous browser edit leave exactly one drawn winner on record', 'service_role', NULL, \$q\$SELECT (SELECT status || '|' || (winner_id IS NOT NULL)::text FROM public.giveaways WHERE id = '00000000-0000-0000-0000-0000000e0b05') || '|' || (SELECT count(*) FROM public.audit_log WHERE metadata->>'giveaway_id' = '00000000-0000-0000-0000-0000000e0b05')\$q\$, 'complete|true|1');" >/dev/null
