-- A buyer or seller filing a dispute on an order was refused with "Payout fields can only be changed by the payout system":
-- the step that puts the seller's earnings on hold ran with the member's own rights, and the payout guard (correctly)
-- refuses members. The hold now runs with the function owner's rights. It only ever sets the hold, for the order the
-- new dispute names; who may file a dispute is still decided by the existing filing rule.
CREATE OR REPLACE FUNCTION public.disputes_hold_order_payout()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
BEGIN
    IF NEW.order_id IS NOT NULL THEN
        UPDATE public.orders SET payout_held = true WHERE id = NEW.order_id AND payout_held IS DISTINCT FROM true;
    END IF;
    RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.disputes_hold_order_payout() FROM PUBLIC, anon, authenticated;
