-- Reverses recovery.sql.
ALTER TABLE public.live_stream_presence ENABLE TRIGGER reward_activity_presence;
ALTER TABLE public.follows ENABLE TRIGGER reward_activity_follow;
ALTER TABLE public.stories ENABLE TRIGGER reward_activity_story;
ALTER TABLE public.trades ENABLE TRIGGER reward_activity_trade;
ALTER TABLE public.orders ENABLE TRIGGER reward_activity_order_insert;
ALTER TABLE public.orders ENABLE TRIGGER reward_activity_order_paid;
