-- Rehearsal-only removal. Production recovery keeps every record.
DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.order_returns) THEN RAISE EXCEPTION 'Refusing to remove return records; use recovery.sql'; END IF; END $$;
DROP TRIGGER IF EXISTS trg_order_returns_updated ON public.order_returns;
DROP POLICY IF EXISTS "Return participants read" ON public.order_returns;
DROP FUNCTION IF EXISTS public.record_order_return_refund(uuid,text,integer,boolean,text);
DROP FUNCTION IF EXISTS public.record_order_return_tracking(text,text,text,timestamptz);
DROP FUNCTION IF EXISTS public.claim_order_return_label(uuid);
DROP FUNCTION IF EXISTS public.release_order_return_label_claim(uuid);
DROP FUNCTION IF EXISTS public.record_order_return_label(uuid,text,text,text,text,integer);
DROP FUNCTION IF EXISTS public.escalate_order_return(uuid);
DROP FUNCTION IF EXISTS public.decide_order_return(uuid,text,text);
DROP FUNCTION IF EXISTS public.request_order_return(uuid,text);
DROP FUNCTION IF EXISTS public.order_return_delivery_at(public.orders);
DROP TABLE public.order_returns;
