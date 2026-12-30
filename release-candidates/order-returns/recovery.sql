-- Switch the return workflow off without deleting a request, label, tracking or refund record.
REVOKE EXECUTE ON FUNCTION public.request_order_return(uuid,text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.decide_order_return(uuid,text,text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.escalate_order_return(uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.claim_order_return_label(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.release_order_return_label_claim(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.record_order_return_label(uuid,text,text,text,text,integer) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.record_order_return_tracking(text,text,text,timestamptz) FROM service_role;
REVOKE EXECUTE ON FUNCTION public.record_order_return_refund(uuid,text,integer,boolean,text) FROM service_role;
DROP POLICY IF EXISTS "Return participants read" ON public.order_returns;
