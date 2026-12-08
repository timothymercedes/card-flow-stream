# All sessions share only the throwaway socket. Two starts plus a result edit: one draw.
$P -v ON_ERROR_STOP=1 -c "UPDATE public.live_streams SET status='ended' WHERE seller_id='00000000-0000-0000-0000-000000000005' AND status='live'; UPDATE public.live_streams SET status='live' WHERE id='00000000-0000-0000-0000-00000000ba04';" >/dev/null
BH="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000005\"}'; set role authenticated;"
BS='00000000-0000-0000-0000-00000000ba04'
( $M -c "$BH SELECT public.spin_break_wheel('$BS','00000000-0000-0000-0000-00000000bc04');" >/dev/null 2>&1 ) &
( $M -c "$BH SELECT public.spin_break_wheel('$BS','00000000-0000-0000-0000-00000000bc05');" >/dev/null 2>&1 ) &
( $M -c "$BH UPDATE public.live_streams SET break_wheel_target_slot=999 WHERE id='$BS';" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('BW.R1 simultaneous starts and tampering create one draw matching the displayed target', 'service_role',NULL, \$q\$SELECT count(*) || '|' || bool_and(d.slot_number=s.break_wheel_target_slot) FROM public.break_wheel_draws d JOIN public.live_streams s ON s.id=d.stream_id WHERE d.stream_id='$BS'\$q\$, '1|true'); SELECT pg_sleep(6.6);" >/dev/null
BD=$($P -At -c "SELECT id FROM public.break_wheel_draws WHERE stream_id='$BS'")
( $M -c "$BH SELECT public.settle_break_wheel('$BS','$BD');" >/dev/null 2>&1 ) &
( $M -c "$BH SELECT public.settle_break_wheel('$BS','$BD');" >/dev/null 2>&1 ) &
( $M -c "$BH SELECT public.spin_break_wheel('$BS',gen_random_uuid());" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('BW.R2 simultaneous settlement and start preserve one completed draw', 'service_role',NULL, \$q\$SELECT count(*) || '|' || bool_and(settled_at IS NOT NULL AND outcome='revealed') FROM public.break_wheel_draws WHERE stream_id='$BS'\$q\$, '1|true');" >/dev/null
