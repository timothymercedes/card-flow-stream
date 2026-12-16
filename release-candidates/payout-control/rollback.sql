-- Rehearsal only (empty records). Once real records exist use recovery.sql instead; never drop history.
DROP FUNCTION IF EXISTS public.withdrawal_alert_review(uuid,text,text,text);
DROP FUNCTION IF EXISTS public.withdrawal_record_not_sent(uuid,uuid,text,jsonb);
DROP FUNCTION IF EXISTS public.seller_payout_controlled(uuid,text,interval);
DROP FUNCTION IF EXISTS public.payout_control_note(text,text,uuid,text,jsonb);
DROP FUNCTION IF EXISTS public.payout_control_seen_payout(text,text,text,bigint,boolean,text,text,timestamptz);
DROP FUNCTION IF EXISTS public.payout_control_observe(text,text,uuid,text,text,text,text,integer,boolean,boolean,bigint,bigint,text);
DROP TABLE IF EXISTS public.withdrawal_alert_reviews;
DROP TABLE IF EXISTS public.seller_payout_control_events;
DROP TABLE IF EXISTS public.seller_payout_control;
DROP FUNCTION IF EXISTS public.payout_control_history_guard();
