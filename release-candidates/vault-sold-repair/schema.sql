-- Three steps that mark a Vault item sold wrote to an 'updated_at' column that neither vault_cards nor listings has,
-- so each refused: a Vault item sold in a live show, a Vault-backed Marketplace listing marked sold, and any Vault item
-- becoming sold. Only that assignment is removed; nothing else changes. Found Dec 12 2026.
CREATE OR REPLACE FUNCTION public.mark_vault_card_sold_on_queue_sold()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.vault_card_id IS NOT NULL AND NEW.sold_to IS NOT NULL AND OLD.sold_to IS DISTINCT FROM NEW.sold_to THEN
    IF NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id = NEW.order_id AND o.payment_status = 'paid'
      AND o.buyer_id = NEW.sold_to AND o.seller_id = NEW.host_id) THEN
      RAISE EXCEPTION 'Vault sale requires verified payment' USING ERRCODE='42501';
    END IF;
    UPDATE public.vault_cards SET status = 'sold'
      WHERE id = NEW.vault_card_id AND user_id = NEW.host_id AND status <> 'sold';
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.cleanup_prebid_on_vault_sold()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  became_sold boolean := (
    (NEW.status = 'sold' AND OLD.status IS DISTINCT FROM 'sold')
    OR (COALESCE(NEW.is_sold, false) = true AND COALESCE(OLD.is_sold, false) = false)
  );
BEGIN
  IF became_sold THEN
    -- Remove from scheduled Pre-Bid stores
    DELETE FROM public.auction_queue q
    USING public.live_streams s
    WHERE q.vault_card_id = NEW.id
      AND q.sale_type = 'prebid'
      AND q.stream_id = s.id
      AND s.status = 'scheduled';

    -- Cancel any active marketplace listing tied to this vault card
    UPDATE public.listings
       SET auction_status = 'cancelled'
     WHERE vault_card_id = NEW.id
       AND auction_status = 'active';

    -- Keep status + is_sold in sync
    IF NEW.status <> 'sold' THEN NEW.status := 'sold'; END IF;
    IF COALESCE(NEW.is_sold, false) = false THEN NEW.is_sold := true; END IF;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_vault_listing_link()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.vault_card_id IS NOT NULL AND NEW.auction_status = 'active' THEN
      UPDATE public.vault_cards
        SET listed_listing_id = NEW.id
        WHERE id = NEW.vault_card_id;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.vault_card_id IS NOT NULL AND NEW.auction_status IS DISTINCT FROM OLD.auction_status THEN
      IF NEW.auction_status = 'sold' THEN
        UPDATE public.vault_cards
          SET listed_listing_id = NULL,
              is_sold = true,
              status = 'sold'
          WHERE id = NEW.vault_card_id;
      ELSIF NEW.auction_status IN ('cancelled','expired','ended') THEN
        UPDATE public.vault_cards
          SET listed_listing_id = NULL
          WHERE id = NEW.vault_card_id AND listed_listing_id = NEW.id;
      ELSIF NEW.auction_status = 'active' THEN
        UPDATE public.vault_cards
          SET listed_listing_id = NEW.id
          WHERE id = NEW.vault_card_id;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END;
$function$;

