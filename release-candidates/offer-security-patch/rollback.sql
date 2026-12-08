-- REHEARSAL ONLY. Production uses recovery.sql, never restores known vulnerable browser permissions.
DO $$ BEGIN IF current_setting('pullbid.rehearsal',true) IS DISTINCT FROM 'on' THEN
  RAISE EXCEPTION 'Use recovery.sql in production; full reversal is rehearsal-only'; END IF; END $$;
-- Part 11: retain permanent draws and their immutable-record trigger.
DROP TRIGGER IF EXISTS a_break_wheel_browser_guard ON public.live_streams;
DROP FUNCTION IF EXISTS public.break_wheel_browser_guard();
DROP FUNCTION IF EXISTS public.dismiss_break_wheel(uuid,uuid);
DROP FUNCTION IF EXISTS public.settle_break_wheel(uuid,uuid);
DROP FUNCTION IF EXISTS public.spin_break_wheel(uuid,uuid);
DROP FUNCTION IF EXISTS public.read_break_wheel(uuid);

-- Undoes all ten parts (each block can also be run on its own, newest first). NOTHING IS DELETED.
-- Parts 1-5 and 8-9 added only guards, so removing them returns those rules to exactly what was recorded on
-- Dec 8 2026. Parts 6, 7 and 10 also created four record tables (giveaway_redraw_requests,
-- giveaway_redraw_approvers, wheel_spin_draws, giveaway_prize_orders): those tables and every row in them are
-- KEPT. Undoing only removes the entry points and guards, so the records can no longer be added to from a
-- browser but stay readable by PullBid Live. Offers, bids, giveaways, winners, redraw decisions, wheel results,
-- prize orders, cancellation requests, receipts and audit entries written while the patch was applied all stay
-- exactly as they are. Safe to run at any time, before or after real activity.
-- NOTE for parts 3, 6, 7 and 10: the Preview app detects a missing database step and falls back by itself to
-- the behaviour it had before (for the wheel and the prize order that means the faults described in the
-- README return).

-- Part 10: giveaway prize orders. Puts back the two live functions exactly as they were (the general order
-- rule without the giveaway exception, and the earlier prize step). Prize orders already created stay.
\ir live/restore_giveaway_prize_order_functions.sql

-- Part 9: receipts.
DROP TRIGGER IF EXISTS a_receipts_browser_guard ON public.receipts;
DROP FUNCTION IF EXISTS public.receipts_browser_guard();

-- Part 8: cancellation requests.
DROP TRIGGER IF EXISTS a_order_cancellations_browser_guard ON public.order_cancellations;
DROP FUNCTION IF EXISTS public.order_cancellations_browser_guard();

-- Part 7: prize wheel. The removed row rule is put back word for word.
DROP TRIGGER IF EXISTS a_wheel_spins_browser_guard ON public.wheel_spins;
DROP FUNCTION IF EXISTS public.wheel_spins_browser_guard();
DROP TRIGGER IF EXISTS a_wheel_slots_browser_guard ON public.wheel_slots;
DROP FUNCTION IF EXISTS public.wheel_slots_browser_guard();
DROP TRIGGER IF EXISTS a_spin_wheels_browser_guard ON public.spin_wheels;
DROP FUNCTION IF EXISTS public.spin_wheels_browser_guard();
DROP FUNCTION IF EXISTS public.settle_live_wheel_spin(uuid);
DROP FUNCTION IF EXISTS public.spin_live_wheel(uuid);
DROP FUNCTION IF EXISTS public.wheel_settle_open_draw(uuid);
DROP TRIGGER IF EXISTS trg_spin_wheels_restrict_viewer ON public.spin_wheels;
CREATE TRIGGER trg_spin_wheels_restrict_viewer BEFORE UPDATE ON public.spin_wheels FOR EACH ROW EXECUTE FUNCTION public.spin_wheels_restrict_viewer_update();
DROP POLICY IF EXISTS "Viewer triggers allowed spin" ON public.spin_wheels;
CREATE POLICY "Viewer triggers allowed spin" ON public.spin_wheels FOR UPDATE TO authenticated
  USING ((auth.uid() IS NOT NULL) AND (viewer_can_spin = true) AND (is_open = true) AND (is_spinning = false))
  WITH CHECK ((auth.uid() IS NOT NULL) AND (viewer_can_spin = true) AND (is_open = true) AND (seller_id = (SELECT sw.seller_id FROM public.spin_wheels sw WHERE (sw.id = spin_wheels.id))));

-- Part 6: giveaway redraws. The request and authorisation records stay; only the steps that add to them go.
DROP FUNCTION IF EXISTS public.withdraw_giveaway_redraw(uuid);
DROP FUNCTION IF EXISTS public.decide_giveaway_redraw(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.request_giveaway_redraw(uuid, text, text);
DROP FUNCTION IF EXISTS public.set_giveaway_redraw_approver(uuid, boolean);
DROP FUNCTION IF EXISTS public.giveaway_redraw_notice(uuid, text, text, text, text);
DROP POLICY IF EXISTS "Host, original winner and approvers read redraw requests" ON public.giveaway_redraw_requests;
DROP FUNCTION IF EXISTS public.giveaway_redraw_can_approve(uuid);
-- (the "records are permanent" rule on giveaway_redraw_requests is deliberately left in place)

-- Parts 5 to 1.
DROP TRIGGER IF EXISTS a_insurance_claims_browser_guard ON public.insurance_claims;
DROP FUNCTION IF EXISTS public.insurance_claims_browser_guard();
DROP TRIGGER IF EXISTS a_stream_tips_browser_guard ON public.stream_tips;
DROP FUNCTION IF EXISTS public.stream_tips_browser_guard();
DROP TRIGGER IF EXISTS z_giveaways_winner_audit ON public.giveaways;
DROP FUNCTION IF EXISTS public.giveaways_winner_audit();
DROP TRIGGER IF EXISTS a_giveaways_browser_guard ON public.giveaways;
DROP FUNCTION IF EXISTS public.giveaways_browser_guard();
DROP FUNCTION IF EXISTS public.draw_giveaway_winner(uuid);
DROP TRIGGER IF EXISTS a_listing_bids_browser_guard ON public.listing_bids;
DROP FUNCTION IF EXISTS public.listing_bids_browser_guard();
DROP TRIGGER IF EXISTS a_offers_browser_guard ON public.offers;
DROP FUNCTION IF EXISTS public.offers_browser_guard();
