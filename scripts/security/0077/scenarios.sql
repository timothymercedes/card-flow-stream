\set ON_ERROR_STOP 1
\pset tuples_only on
CREATE FUNCTION public.expect_denied(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS denied: % (%)', label, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FAIL not denied: %', label;
END $$;
CREATE FUNCTION public.expect_true(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'PASS allowed: %', label; END $$;
GRANT EXECUTE ON FUNCTION public.expect_denied(text,text), public.expect_true(text,boolean) TO PUBLIC;

-- fixtures (as owner)
INSERT INTO public.vault_cards(id,user_id,name) VALUES ('00000000-0000-0000-0000-0000000000a1','11111111-1111-1111-1111-111111111111','Unsold');
INSERT INTO public.vault_cards(id,user_id,name,status,is_sold,sold_at) VALUES ('00000000-0000-0000-0000-0000000000a2','11111111-1111-1111-1111-111111111111','Sold','sold',true,now());
INSERT INTO public.live_streams VALUES ('00000000-0000-0000-0000-00000000005a','22222222-2222-2222-2222-222222222222');
INSERT INTO public.stream_collab_invites(id,stream_id,host_id,invitee_id,status) VALUES ('00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-00000000005a','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','accepted');
INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,grant_source) VALUES ('00000000-0000-0000-0000-00000000005a','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','collaboration');
INSERT INTO public.stream_collab_participants(stream_id,user_id) VALUES ('00000000-0000-0000-0000-00000000005a','11111111-1111-1111-1111-111111111111');
INSERT INTO public.stream_collab_invites(id,stream_id,host_id,invitee_id,status) VALUES ('00000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-00000000005a','22222222-2222-2222-2222-222222222222','66666666-6666-6666-6666-666666666666','pending');
-- a stale collaboration grant whose invite is long gone (backfill must revoke it)
INSERT INTO public.live_streams VALUES ('00000000-0000-0000-0000-00000000005b','22222222-2222-2222-2222-222222222222');
INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,grant_source) VALUES ('00000000-0000-0000-0000-00000000005b','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','legacy_unverified');
INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,grant_source) VALUES ('00000000-0000-0000-0000-00000000005b','22222222-2222-2222-2222-222222222222','44444444-4444-4444-4444-444444444444','manual');
INSERT INTO public.stories(id,user_id,moderation_status) VALUES ('00000000-0000-0000-0000-0000000000d1','11111111-1111-1111-1111-111111111111','approved');
INSERT INTO public.user_roles VALUES ('33333333-3333-3333-3333-333333333333','moderator'), ('55555555-5555-5555-5555-555555555555','moderator');
INSERT INTO public.suspended VALUES ('55555555-5555-5555-5555-555555555555');

\i scripts/security/0077/0077_six_findings.sql
-- rerun must be safe (idempotent)
\i scripts/security/0077/0077_six_findings.sql

SELECT public.expect_true('backfill revoked stale legacy collaboration grant', (SELECT grant_source FROM public.stream_moderators WHERE stream_id='00000000-0000-0000-0000-00000000005b' AND mod_user_id='11111111-1111-1111-1111-111111111111')='revoked');
SELECT public.expect_true('backfill kept manual grant', (SELECT grant_source FROM public.stream_moderators WHERE mod_user_id='44444444-4444-4444-4444-444444444444')='manual');
SELECT public.expect_true('backfill kept live accepted collaboration grant', (SELECT grant_source FROM public.stream_moderators WHERE stream_id='00000000-0000-0000-0000-00000000005a')='collaboration');

-- ===== buyer (user 1) as a signed-in client =====
SET ROLE authenticated; SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
-- Finding 1: sold cards
SELECT public.expect_denied('un-sell a sold card (is_sold=false)', $q$UPDATE public.vault_cards SET is_sold=false, status='available', sold_at=NULL WHERE id='00000000-0000-0000-0000-0000000000a2'$q$);
SELECT public.expect_denied('change sold card status only', $q$UPDATE public.vault_cards SET status='available' WHERE id='00000000-0000-0000-0000-0000000000a2'$q$);
SELECT public.expect_denied('reassign sold card identity', $q$UPDATE public.vault_cards SET card_identity_id='x' WHERE id='00000000-0000-0000-0000-0000000000a2'$q$);
SELECT public.expect_denied('self-mark unsold card sold', $q$UPDATE public.vault_cards SET is_sold=true WHERE id='00000000-0000-0000-0000-0000000000a1'$q$);
SELECT public.expect_denied('insert pre-sold card', $q$INSERT INTO public.vault_cards(user_id,name,status,is_sold) VALUES ('11111111-1111-1111-1111-111111111111','x','sold',true)$q$);
UPDATE public.vault_cards SET showcase_order=1 WHERE id='00000000-0000-0000-0000-0000000000a2';
UPDATE public.vault_cards SET name='Renamed', status='listed' WHERE id='00000000-0000-0000-0000-0000000000a1';
INSERT INTO public.vault_cards(user_id,name) VALUES ('11111111-1111-1111-1111-111111111111','New card');
SELECT public.expect_true('owner edits unsold card, showcases sold card, adds card', (SELECT count(*) FROM public.vault_cards WHERE name IN ('Renamed','New card'))=2);
-- Finding 2: credits
SELECT public.expect_denied('direct award_credits RPC', $q$SELECT public.award_credits(1000000,'reward_claim',NULL,NULL)$q$);
SELECT public.expect_denied('forge trusted flag then award', $q$SELECT set_config('pullbid.trusted_credit_grant','on',true), public.award_credits(10,'reward_claim',NULL,NULL)$q$);
SELECT public.expect_denied('insert wallet row', $q$INSERT INTO public.credit_wallets(user_id,balance) VALUES ('11111111-1111-1111-1111-111111111111',999999)$q$);
SELECT public.expect_denied('insert ledger row', $q$INSERT INTO public.credit_transactions(user_id,amount) VALUES ('11111111-1111-1111-1111-111111111111',999999)$q$);
SELECT public.spin_collection_wheel('set-a');
SELECT public.expect_true('wheel spin still grants credits once', (SELECT balance FROM public.credit_wallets WHERE user_id='11111111-1111-1111-1111-111111111111')=100);
SELECT public.expect_denied('repeat spin for same set', $q$SELECT public.spin_collection_wheel('set-a')$q$);
SELECT public.expect_denied('award after spin (flag consumed)', $q$SELECT public.award_credits(10,'wheel_spin',NULL,NULL)$q$);
-- Finding 3: stories
INSERT INTO public.stories(id,user_id,moderation_status) VALUES ('00000000-0000-0000-0000-0000000000d2','11111111-1111-1111-1111-111111111111','approved');
SELECT public.expect_true('client-chosen approved status is forced to pending', (SELECT moderation_status FROM public.stories WHERE id='00000000-0000-0000-0000-0000000000d2')='pending');
SELECT public.expect_denied('submitter approves own story', $q$UPDATE public.stories SET moderation_status='approved' WHERE id='00000000-0000-0000-0000-0000000000d2'$q$);
UPDATE public.stories SET caption='edit' WHERE id='00000000-0000-0000-0000-0000000000d2';
SELECT public.expect_true('owner can still edit non-moderation fields', (SELECT caption FROM public.stories WHERE id='00000000-0000-0000-0000-0000000000d2')='edit');
-- Finding 4: stream access
SELECT public.expect_true('accepted collaborator is staff', public.is_stream_staff('00000000-0000-0000-0000-00000000005a','11111111-1111-1111-1111-111111111111'));
-- Finding 5: break slots
SELECT public.expect_denied('direct break slot insert with paid order', $q$INSERT INTO public.break_slots(stream_id,buyer_id,order_id,slot_number) VALUES ('00000000-0000-0000-0000-00000000005a','11111111-1111-1111-1111-111111111111',gen_random_uuid(),7)$q$);
RESET ROLE;

-- moderator / suspended moderator
SET ROLE authenticated; SELECT set_config('test.uid','55555555-5555-5555-5555-555555555555',false);
SELECT public.expect_denied('suspended moderator approves story', $q$UPDATE public.stories SET moderation_status='approved' WHERE id='00000000-0000-0000-0000-0000000000d2'$q$);
SELECT set_config('test.uid','33333333-3333-3333-3333-333333333333',false);
UPDATE public.stories SET moderation_status='approved' WHERE id='00000000-0000-0000-0000-0000000000d2';
SELECT public.expect_true('active reviewer approves story', (SELECT moderation_status FROM public.stories WHERE id='00000000-0000-0000-0000-0000000000d2')='approved');
RESET ROLE;

-- host (user 2) withdraws the accepted invite
SET ROLE authenticated; SELECT set_config('test.uid','22222222-2222-2222-2222-222222222222',false);
SELECT public.expect_denied('host accepts on invitee behalf', $q$UPDATE public.stream_collab_invites SET status='accepted' WHERE id='00000000-0000-0000-0000-0000000000c2'$q$);
DELETE FROM public.stream_collab_invites WHERE id='00000000-0000-0000-0000-0000000000c1';
RESET ROLE;
SELECT public.expect_true('withdrawal revoked derived moderator grant', (SELECT grant_source FROM public.stream_moderators WHERE stream_id='00000000-0000-0000-0000-00000000005a' AND mod_user_id='11111111-1111-1111-1111-111111111111')='revoked');
SET ROLE authenticated; SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
SELECT public.expect_true('withdrawn collaborator no longer staff', NOT public.is_stream_staff('00000000-0000-0000-0000-00000000005a','11111111-1111-1111-1111-111111111111'));
RESET ROLE;

-- trusted paths still work
SET ROLE service_role; SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
UPDATE public.vault_cards SET is_sold=true, status='sold', sold_at=now() WHERE id='00000000-0000-0000-0000-0000000000a1';
SELECT public.expect_true('service settlement can mark sold', (SELECT is_sold FROM public.vault_cards WHERE id='00000000-0000-0000-0000-0000000000a1'));
UPDATE public.stories SET moderation_status='approved' WHERE moderation_status='pending';
SELECT public.claim_reward('milestone_1_set');
SELECT public.expect_true('service reward claim grants credits through ledger', (SELECT balance FROM public.credit_wallets WHERE user_id='11111111-1111-1111-1111-111111111111')=600);
RESET ROLE;
SELECT 'ALL SCENARIOS PASSED' AS result;
