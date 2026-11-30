-- Disposable fixtures only: exercise restrictive policies against permissive write grants.
CREATE POLICY fixture_track_writer ON public.stream_cohost_tracks FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
CREATE POLICY fixture_track_updater ON public.stream_cohost_tracks FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
SELECT set_config('review.user_id','20000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
INSERT INTO public.stream_cohost_tracks VALUES ('31000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');
DO $$ DECLARE affected integer; BEGIN
 UPDATE public.stream_cohost_tracks SET id=id;
 GET DIAGNOSTICS affected = ROW_COUNT;
 IF affected <> 1 THEN RAISE EXCEPTION 'host track update denied'; END IF;
END $$;
RESET ROLE;
SELECT set_config('review.user_id','20000000-0000-0000-0000-000000000003',false);
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN
  INSERT INTO public.stream_cohost_tracks VALUES ('31000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',auth.uid());
  RAISE EXCEPTION 'stale participant published a track';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 IF EXISTS (SELECT 1 FROM public.stream_cohost_tracks) THEN RAISE EXCEPTION 'stale participant read host tracks'; END IF;
END $$;
RESET ROLE;
-- A matching paid order cannot authorize a different seller's Vault card.
INSERT INTO public.vault_cards VALUES ('51000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','owned',NULL);
INSERT INTO public.auction_queue(id,host_id,stream_id,vault_card_id) VALUES
 ('71000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','51000000-0000-0000-0000-000000000001');
SET ROLE service_role;
DO $$ BEGIN
 BEGIN
  UPDATE public.auction_queue SET sold_to='20000000-0000-0000-0000-000000000002',order_id='60000000-0000-0000-0000-000000000001',status='sold'
   WHERE id='71000000-0000-0000-0000-000000000001';
  RAISE EXCEPTION 'sale used another sellers Vault card';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT status FROM public.vault_cards WHERE id='51000000-0000-0000-0000-000000000001') <> 'owned' THEN RAISE EXCEPTION 'rejected sale modified Vault'; END IF;
END $$;
SELECT 'PASS: host track writes preserved; stale publishing denied; cross-seller Vault sale denied' AS result;