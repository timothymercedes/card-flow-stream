-- Minimal copy of the parts of the live structure the release function touches.
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, title text, description text, price numeric, buy_now_price numeric,
  image_url text, product_details jsonb, is_auction boolean DEFAULT false, auction_status text DEFAULT 'active', auction_ends_at timestamptz,
  closed_at timestamptz, closed_by text, closed_winner_id uuid);
CREATE TABLE offers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid REFERENCES listings(id) ON DELETE CASCADE, buyer_id uuid, seller_id uuid,
  amount numeric, status text DEFAULT 'pending', CONSTRAINT offers_status_check CHECK (status = ANY (ARRAY['pending','accepted','rejected'])));
CREATE TABLE orders (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), listing_id uuid, buyer_id uuid, seller_id uuid, amount numeric, shipping_amount numeric,
  payment_status text DEFAULT 'awaiting_payment', stripe_payment_intent_id text);
CREATE TABLE notifications (id bigserial PRIMARY KEY, user_id uuid, type text, body text, link text);
CREATE FUNCTION notify_user(_user_id uuid, _type text, _category text, _body text, _link text) RETURNS void LANGUAGE sql AS
  $$ INSERT INTO public.notifications(user_id,type,body,link) VALUES (_user_id,_type,_body,_link) $$;
-- The live bell's own checks on type, text length and link, so a refused notice cannot pass unnoticed.
CREATE FUNCTION notifications_validate_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.body IS NULL OR length(NEW.body) = 0 OR length(NEW.body) > 500 THEN RAISE EXCEPTION 'Notification body must be 1..500 chars'; END IF;
  IF NOT (NEW.type = ANY(ARRAY['won','sale','order','payment','payment_failed','payment_pending','follow','new_follower','like','comment','mention','reply','dm','message',
    'collab_invite','collab_join','collab_request','collab_accepted','giveaway','giveaway_win','tip','shoutout','ko_request','ko_accepted','verification','verification_request',
    'seller_agreement_reaccept','dispute','dispute_update','dispute_opened','dispute_evidence_submitted','dispute_status_changed','dispute_escalated','dispute_resolved',
    'report_filed','report_resolved','admin_warning_issued','admin_note','shipping','shipped','delivered','listing','listing_sold','offer','system','announcement','warning','support',
    'seller_live','order_packed','order_ready_for_dropoff','order_shipped','order_delivered','order_cancelled'])) THEN RAISE EXCEPTION 'Notification type % is not allowed', NEW.type; END IF;
  IF NEW.link IS NOT NULL AND (length(NEW.link) > 200 OR left(NEW.link,1) <> '/') THEN RAISE EXCEPTION 'Bad notification link'; END IF;
  RETURN NEW; END $$;
CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION notifications_validate_insert();
CREATE TABLE results (n serial, name text, ok boolean); CREATE TABLE results2 (v text);
CREATE FUNCTION t(_name text, _ok boolean) RETURNS void LANGUAGE sql AS $$ INSERT INTO results(name, ok) VALUES (_name, COALESCE(_ok,false)) $$;
CREATE FUNCTION fails(_sql text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN false; EXCEPTION WHEN OTHERS THEN RETURN true; END $$;
CREATE TABLE c (name text, listing uuid, offer uuid, ord uuid, buyer uuid, seller uuid, other uuid);
-- One case: an $11.25 listing whose $2.00 offer was accepted, with its unpaid order in the buyer's cart.
CREATE FUNCTION reset_case(_name text, _with_order boolean DEFAULT true, _intent text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE l uuid; o uuid; r uuid; b uuid := gen_random_uuid(); s uuid := gen_random_uuid();
BEGIN
  DELETE FROM c; DELETE FROM notifications; DELETE FROM orders; DELETE FROM results2;
  INSERT INTO listings(seller_id,title,description,price,image_url,product_details,closed_at,closed_by,closed_winner_id)
    VALUES (s,'Dark Dugtrio','Near mint',11.25,'https://x/1.jpg','{"photos":["a","b"]}',now(),'offer',b) RETURNING id INTO l;
  INSERT INTO offers(listing_id,buyer_id,seller_id,amount,status) VALUES (l,b,s,2.00,'accepted') RETURNING id INTO o;
  IF _with_order THEN INSERT INTO orders(listing_id,buyer_id,seller_id,amount,shipping_amount,stripe_payment_intent_id) VALUES (l,b,s,2.80,0.80,_intent) RETURNING id INTO r; END IF;
  INSERT INTO c VALUES (_name,l,o,r,b,s,gen_random_uuid());
END $$;
