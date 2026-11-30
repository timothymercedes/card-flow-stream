\set ON_ERROR_STOP on
INSERT INTO public.live_streams(id,seller_id,status,is_active) VALUES ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','live',true);
INSERT INTO public.stream_collab_participants VALUES ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');
INSERT INTO public.stream_cohost_tracks SELECT id,stream_id,user_id FROM public.stream_collab_participants;
INSERT INTO public.stream_moderators SELECT id,stream_id,user_id,'collaboration' FROM public.stream_collab_participants;
INSERT INTO public.stream_collab_invites VALUES ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','accepted');
INSERT INTO public.stream_collab_join_requests VALUES ('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','accepted');
DO $$ BEGIN
 IF NOT public.security_review_current_collaborator('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002') THEN RAISE EXCEPTION 'accepted participant denied'; END IF;
END $$;
DELETE FROM public.stream_collab_invites;
SELECT set_config('review.user_id','20000000-0000-0000-0000-000000000002',false);
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.live_streams) <> 1 OR (SELECT count(*) FROM public.stream_collab_participants) <> 1 OR (SELECT count(*) FROM public.stream_cohost_tracks) <> 1 THEN RAISE EXCEPTION 'accepted sibling lost private reads'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.stream_collab_participants) <> 1 THEN RAISE EXCEPTION 'sibling acceptance must retain participant'; END IF;
END $$;
UPDATE public.stream_collab_join_requests SET status='withdrawn';
SET ROLE authenticated;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.live_streams) OR EXISTS (SELECT 1 FROM public.stream_collab_participants) OR EXISTS (SELECT 1 FROM public.stream_cohost_tracks) THEN RAISE EXCEPTION 'former collaborator retained private reads'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.stream_collab_participants) OR EXISTS (SELECT 1 FROM public.stream_cohost_tracks) THEN RAISE EXCEPTION 'withdrawal left membership or tracks'; END IF;
 IF (SELECT grant_source FROM public.stream_moderators LIMIT 1) <> 'revoked' THEN RAISE EXCEPTION 'moderator grant not revoked'; END IF;
 IF public.security_review_current_collaborator('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002') THEN RAISE EXCEPTION 'former participant authorized'; END IF;
END $$;
-- A manually stale membership without accepted source grants nothing.
INSERT INTO public.stream_collab_participants VALUES ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003');
DO $$ BEGIN
 IF public.security_review_current_collaborator('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003') THEN RAISE EXCEPTION 'stale participant authorized'; END IF;
END $$;
SELECT set_config('review.user_id','',false);
SET ROLE anon;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM public.live_streams) THEN RAISE EXCEPTION 'guest retained private room access'; END IF;
END $$;
RESET ROLE;
SELECT set_config('review.user_id','20000000-0000-0000-0000-000000000001',false);
SET ROLE authenticated;
DO $$ BEGIN
 IF (SELECT count(*) FROM public.live_streams) <> 1 THEN RAISE EXCEPTION 'host lost private room access'; END IF;
END $$;
RESET ROLE;

INSERT INTO public.vault_cards VALUES ('50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','owned',NULL);
INSERT INTO public.orders VALUES ('60000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','awaiting_payment');
INSERT INTO public.auction_queue(id,host_id,stream_id,title,vault_card_id) VALUES ('70000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Real queue item','50000000-0000-0000-0000-000000000001');
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN
   UPDATE public.auction_queue SET sold_to='20000000-0000-0000-0000-000000000002',order_id='60000000-0000-0000-0000-000000000001',status='sold';
   RAISE EXCEPTION 'host was able to sell without verified settlement';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   INSERT INTO public.auction_queue(id,host_id,status,sold_to) VALUES ('70000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','sold','20000000-0000-0000-0000-000000000002');
   RAISE EXCEPTION 'host inserted forged sale';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.auction_queue SET title='Allowed title edit',status='running';
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ BEGIN
 BEGIN
   UPDATE public.auction_queue SET sold_to='20000000-0000-0000-0000-000000000002',order_id='60000000-0000-0000-0000-000000000001',status='sold';
   RAISE EXCEPTION 'unpaid service sale passed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.orders SET payment_status='paid' WHERE id='60000000-0000-0000-0000-000000000001';
UPDATE public.auction_queue SET sold_to='20000000-0000-0000-0000-000000000002',order_id='60000000-0000-0000-0000-000000000001',status='sold';
RESET ROLE;
DO $$ BEGIN
 IF (SELECT status FROM public.vault_cards LIMIT 1) <> 'sold' THEN RAISE EXCEPTION 'verified paid sale not reflected in Vault'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
 BEGIN
   UPDATE public.auction_queue SET sold_to=NULL,status='running';
   RAISE EXCEPTION 'host reversed settled sale';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'PASS: withdrawn collaborators, stale membership, forged host sales, unpaid service sales, verified sale and settled-state preservation' AS result;