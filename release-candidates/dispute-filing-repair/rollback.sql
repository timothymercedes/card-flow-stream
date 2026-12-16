-- Restores the earlier step (members can then no longer file a dispute on an order). Removes no record.
CREATE OR REPLACE FUNCTION public.disputes_hold_order_payout()
 RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
    IF NEW.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = NEW.order_id;
    END IF;
    RETURN NEW;
END;
$function$;
