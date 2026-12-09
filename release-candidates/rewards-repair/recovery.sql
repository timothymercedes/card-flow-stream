-- Safe switch-off: stops new automatic quest and achievement recording. Deletes nothing and keeps the corrected
-- scan and streak steps, because switching those back would refuse every package scan again.
ALTER TABLE public.live_stream_presence DISABLE TRIGGER reward_activity_presence;
ALTER TABLE public.follows DISABLE TRIGGER reward_activity_follow;
ALTER TABLE public.stories DISABLE TRIGGER reward_activity_story;
ALTER TABLE public.trades DISABLE TRIGGER reward_activity_trade;
ALTER TABLE public.orders DISABLE TRIGGER reward_activity_order_insert;
ALTER TABLE public.orders DISABLE TRIGGER reward_activity_order_paid;
