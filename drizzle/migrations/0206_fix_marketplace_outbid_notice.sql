CREATE OR REPLACE FUNCTION public.notify_listing_outbid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE _prev_bidder uuid; _title text;
BEGIN
  -- A notice must never cancel a bid: 'outbid' was refused by the notice rules, which rolled the bid back.
  BEGIN
    SELECT user_id INTO _prev_bidder
    FROM public.listing_bids
    WHERE listing_id = NEW.listing_id
      AND user_id <> NEW.user_id
      AND amount < NEW.amount
    ORDER BY amount DESC, created_at DESC
    LIMIT 1;
    IF _prev_bidder IS NOT NULL THEN
      SELECT title INTO _title FROM public.listings WHERE id = NEW.listing_id;
      PERFORM public.notify_user(
        _user_id => _prev_bidder, _type => 'offer', _category => 'bids',
        _body => 'You were outbid on "' || COALESCE(_title, 'a listing') || '" — new bid $' || NEW.amount::text,
        _link => '/market/' || NEW.listing_id::text
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'outbid notice failed for listing %: %', NEW.listing_id, SQLERRM;
  END;
  RETURN NEW;
END $function$;