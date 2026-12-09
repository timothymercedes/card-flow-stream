-- Private rooms and private video calls no longer send the follower 'is live' notice. Public shows are unchanged.
CREATE OR REPLACE FUNCTION public.notify_followers_on_live()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  seller_name text;
BEGIN
  IF COALESCE(NEW.is_private, false) = false AND ((TG_OP = 'INSERT' AND NEW.is_active = true AND NEW.status = 'live')
     OR (TG_OP = 'UPDATE' AND OLD.is_active = false AND NEW.is_active = true AND NEW.status = 'live')) THEN
    SELECT username INTO seller_name FROM public.profiles WHERE id = NEW.seller_id;
    INSERT INTO public.notifications (user_id, type, body, link, sender_id)
    SELECT f.follower_id,
           'seller_live',
           COALESCE(seller_name, 'A seller you follow') || ' is live: ' || NEW.title,
           '/live/' || NEW.id,
           NEW.seller_id
    FROM public.follows f
    WHERE f.followee_id = NEW.seller_id AND f.notify_on_live = true;
  END IF;
  RETURN NEW;
END;
$function$

;
