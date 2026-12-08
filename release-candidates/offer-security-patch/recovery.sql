-- PRODUCTION FEATURE-DISABLE CANDIDATE. Only after separate approval.
-- Keep every table, row, guard, privacy policy and immutable-history rule.
-- Unlike rehearsal-only rollback.sql this NEVER restores vulnerable browser writes.
-- Disable new draws/decisions. Finishing an already-started draw remains available.
REVOKE EXECUTE ON FUNCTION public.draw_giveaway_winner(uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.request_giveaway_redraw(uuid,text,text) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.decide_giveaway_redraw(uuid,boolean,text) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.set_giveaway_redraw_approver(uuid,boolean) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.spin_live_wheel(uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.spin_break_wheel(uuid,uuid) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.create_giveaway_order(uuid) FROM PUBLIC,anon,authenticated;
-- Service-only contexts retain recovery capability; no money record is rewritten.
