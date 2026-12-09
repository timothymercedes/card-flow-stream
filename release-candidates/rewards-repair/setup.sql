-- Throwaway rehearsal only. The reward steps exactly as they run live today (read Dec 9 2026), and the three live
-- reward triggers the structure snapshot does not carry.
\i live-defs.sql
DROP TRIGGER IF EXISTS trg_award_bid_progress ON public.live_bids;
DROP TRIGGER IF EXISTS trg_shipping_achievements ON public.shipping_scans;
DROP TRIGGER IF EXISTS trg_combo_achievements ON public.user_combo_streaks;
CREATE TRIGGER trg_award_bid_progress AFTER INSERT ON public.live_bids FOR EACH ROW EXECUTE FUNCTION award_bid_progress();
CREATE TRIGGER trg_shipping_achievements AFTER INSERT ON public.shipping_scans FOR EACH ROW EXECUTE FUNCTION check_shipping_achievements();
CREATE TRIGGER trg_combo_achievements AFTER INSERT OR UPDATE ON public.user_combo_streaks FOR EACH ROW EXECUTE FUNCTION check_combo_achievements();
REVOKE ALL ON FUNCTION public.award_xp(integer,text,text), public.bump_quest_progress(text,integer), public.unlock_achievement(uuid,text) FROM PUBLIC, anon, authenticated;
-- Only the reward trigger is under test on orders; the money rules there have their own rehearsals.
ALTER TABLE public.orders DISABLE TRIGGER USER;
ALTER TABLE public.follows DISABLE TRIGGER USER;
ALTER TABLE public.stories DISABLE TRIGGER USER;
ALTER TABLE public.trades DISABLE TRIGGER USER;
ALTER TABLE public.user_achievements DISABLE TRIGGER USER;
