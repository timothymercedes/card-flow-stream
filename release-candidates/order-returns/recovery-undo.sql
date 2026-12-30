GRANT EXECUTE ON FUNCTION public.request_order_return(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_order_return(uuid,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_order_return(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_order_return_label(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_order_return_label_claim(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_order_return_label(uuid,text,text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_order_return_tracking(text,text,text,timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_order_return_refund(uuid,text,integer,boolean,text) TO service_role;
CREATE POLICY "Return participants read" ON public.order_returns FOR SELECT TO authenticated
  USING (buyer_id = (SELECT auth.uid()) OR seller_id = (SELECT auth.uid())
    OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR (SELECT public.has_role((SELECT auth.uid()), 'owner'::public.app_role)));
