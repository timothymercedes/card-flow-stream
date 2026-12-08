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

# ---- Parts 6 to 10 ----
JH="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000005\"}'; set role authenticated;"
JO="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000009\"}'; set role authenticated;"
JB="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000006\"}'; set role authenticated;"
G7='00000000-0000-0000-0000-0000000e0c07'; W5='00000000-0000-0000-0000-0000000a1b05'
# Host and winner press the prize step at the same moment: one prize order.
( $M -c "$JH select public.create_giveaway_order('$G7');" >/dev/null 2>&1 ) &
( $M -c "$JB select public.create_giveaway_order('$G7');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.create_giveaway_order('$G7');" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.3 three simultaneous prize-order requests create exactly one prize order', 'service_role', NULL, \$q\$SELECT (SELECT count(*) FROM public.giveaway_prize_orders WHERE giveaway_id = '$G7') || '|' || (SELECT count(*) FROM public.orders WHERE is_giveaway AND title = 'Giveaway — prize e0c07')\$q\$, '1|1');" >/dev/null
# The Owner approves and declines the same redraw request at the same moment: one decision, at most one winner change.
$M -c "$JH select public.request_giveaway_redraw('$G7','winner_declined','The winner wrote that they do not want the prize.');" >/dev/null
RID=$($P -At -c "select id from public.giveaway_redraw_requests where giveaway_id = '$G7'")
( $M -c "$JO select public.decide_giveaway_redraw('$RID', true, 'Approved after reading the messages.');" >/dev/null 2>&1 ) &
( $M -c "$JO select public.decide_giveaway_redraw('$RID', false, 'Declined after reading the messages.');" >/dev/null 2>&1 ) &
( $M -c "$JO select public.decide_giveaway_redraw('$RID', true, 'Approved a second time at once.');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.create_giveaway_order('$G7');" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.4 simultaneous approve, decline and approve leave one decision, and the winner changed only if it was an approval', 'service_role', NULL, \$q\$SELECT (r.status IN ('approved','declined'))::text || '|' || ((SELECT count(*) FROM public.audit_log a WHERE a.metadata->>'giveaway_id' = '$G7' AND a.event_type = 'giveaway_winner_changed') = CASE WHEN r.status = 'approved' THEN 1 ELSE 0 END)::text || '|' || ((SELECT count(*) FROM public.audit_log a WHERE a.metadata->>'request_id' = r.id::text AND a.event_type IN ('giveaway_redraw_approved','giveaway_redraw_declined')) = 1)::text || '|' || ((SELECT count(*) FROM public.giveaway_prize_orders p WHERE p.giveaway_id = '$G7' AND p.superseded_at IS NULL) <= 1)::text FROM public.giveaway_redraw_requests r WHERE r.id = '$RID'\$q\$, 'true|true|true|true');" >/dev/null
# Three SPIN presses at the same moment: one draw.
( $M -c "$JH select public.spin_live_wheel('$W5');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.spin_live_wheel('$W5');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.spin_live_wheel('$W5');" >/dev/null 2>&1 ) &
( $M -c "$JH update public.wheel_slots set weight = 100 where wheel_id = '$W5';" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.5 three simultaneous spins start exactly one draw, on the slot the wheel shows', 'service_role', NULL, \$q\$SELECT count(*) || '|' || bool_and(d.slot_id = w.spin_target_slot_id)::text FROM public.wheel_spin_draws d JOIN public.spin_wheels w ON w.id = d.wheel_id WHERE d.wheel_id = '$W5'\$q\$, '1|true');" >/dev/null
$M -c "SELECT public.t('R.6 an odds change sent at the same moment either landed before the draw was locked or was refused; the draw record holds the odds it used', 'service_role', NULL, \$q\$SELECT (d.total_weight = (SELECT sum((s->>'weight')::int) FROM jsonb_array_elements(d.slots) s))::text || '|' || (d.total_weight IN (3, 300))::text FROM public.wheel_spin_draws d WHERE d.wheel_id = '$W5'\$q\$, 'true|true');" >/dev/null
$P -c "UPDATE public.wheel_spin_draws SET ends_at = now() - interval '1 second' WHERE wheel_id = '$W5'" >/dev/null
( $M -c "$JH select public.settle_live_wheel_spin('$W5');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.settle_live_wheel_spin('$W5');" >/dev/null 2>&1 ) &
( $M -c "$JH select public.spin_live_wheel('$W5');" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.7 two simultaneous result requests and a new spin record exactly one result and start no second spin', 'service_role', NULL, \$q\$SELECT (SELECT count(*) FROM public.wheel_spins WHERE wheel_id = '$W5') || '|' || (SELECT count(*) FROM public.wheel_spin_draws WHERE wheel_id = '$W5')\$q\$, '1|1');" >/dev/null
# Buyer withdraws while the seller declines the same cancellation request: one outcome.
CR='00000000-0000-0000-0000-00000001cc02'
( $M -c "$JB update public.order_cancellations set status = 'cancelled' where id = '$CR';" >/dev/null 2>&1 ) &
( $M -c "$JH update public.order_cancellations set status = 'declined' where id = '$CR';" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.8 a simultaneous withdraw and decline leave one final outcome that the other cannot overwrite', 'service_role', NULL, \$q\$SELECT (status IN ('cancelled','declined'))::text || '|' || (resolved_at IS NOT NULL)::text FROM public.order_cancellations WHERE id = '$CR'\$q\$, 'true|true');" >/dev/null
