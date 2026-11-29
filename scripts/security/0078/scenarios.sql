\set ON_ERROR_STOP 1
CREATE FUNCTION public.expect_denied(label text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE stmt; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS denied: % (%)', label, SQLERRM; RETURN; END;
  RAISE EXCEPTION 'FAIL not denied: %', label;
END $$;
CREATE FUNCTION public.expect_true(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', label; END IF; RAISE NOTICE 'PASS allowed: %', label; END $$;
GRANT EXECUTE ON FUNCTION public.expect_denied(text,text), public.expect_true(text,boolean) TO PUBLIC;

INSERT INTO public.vault_cards(id,user_id,name) VALUES ('00000000-0000-0000-0000-0000000000a1','11111111-1111-1111-1111-111111111111','Unsold');
INSERT INTO public.vault_cards(id,user_id,name,status,is_sold,sold_at) VALUES ('00000000-0000-0000-0000-0000000000a2','11111111-1111-1111-1111-111111111111','Sold','sold',true,now());
INSERT INTO public.reward_definitions(slug,type,title,credits,xp,badge_slug) VALUES ('set_completion','set_completion','Set',250,100,'badge_set'),('achv','achievement','Achv',50,0,NULL);
INSERT INTO public.arena_companions(id,user_id,xp) VALUES ('00000000-0000-0000-0000-0000000000c1','11111111-1111-1111-1111-111111111111',10);

SET ROLE authenticated; SELECT set_config('test.uid','11111111-1111-1111-1111-111111111111',false);
-- Sold-card immutability (finding: reuse sold cards)
SELECT public.expect_denied('owner un-sells sold card (is_sold)', $$UPDATE public.vault_cards SET is_sold=false WHERE id='00000000-0000-0000-0000-0000000000a2'$$);
SELECT public.expect_denied('owner resets sold status', $$UPDATE public.vault_cards SET status='available', sold_at=NULL WHERE id='00000000-0000-0000-0000-0000000000a2'$$);
SELECT public.expect_denied('owner marks unsold card sold', $$UPDATE public.vault_cards SET is_sold=true WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('owner reassigns card owner', $$UPDATE public.vault_cards SET user_id='33333333-3333-3333-3333-333333333333' WHERE id='00000000-0000-0000-0000-0000000000a1'$$);
SELECT public.expect_denied('owner inserts pre-sold card', $$INSERT INTO public.vault_cards(user_id,name,is_sold) VALUES ('11111111-1111-1111-1111-111111111111','x',true)$$);
UPDATE public.vault_cards SET name='Renamed', estimated_value=12, accept_trades=true WHERE id='00000000-0000-0000-0000-0000000000a1';
SELECT public.expect_true('owner still edits unsold card details', (SELECT name='Renamed' FROM public.vault_cards WHERE id='00000000-0000-0000-0000-0000000000a1'));
UPDATE public.vault_cards SET visibility='private', showcase_order=2 WHERE id='00000000-0000-0000-0000-0000000000a2';
SELECT public.expect_true('owner still sets privacy on sold card', (SELECT visibility='private' FROM public.vault_cards WHERE id='00000000-0000-0000-0000-0000000000a2'));
-- Rewards (finding: claim unearned rewards)
SELECT public.expect_denied('direct claim_reward', $$SELECT * FROM public.claim_reward('set_completion','set-a')$$);
SELECT public.expect_denied('direct claim_reward_for for self', $$SELECT * FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')$$);
SELECT public.expect_denied('self-mark reward ready', $$SELECT public.record_reward_progress('set_completion',10,10,'set-a')$$);
SELECT public.expect_denied('insert ready claim row', $$INSERT INTO public.reward_claims(user_id,reward_def_id,context_key,status) SELECT '11111111-1111-1111-1111-111111111111',id,'set-a','ready_to_claim' FROM public.reward_definitions WHERE slug='set_completion'$$);
-- Arena / XP (finding: award themselves arena experience)
SELECT public.expect_denied('raise own companion xp', $$UPDATE public.arena_companions SET xp=99999 WHERE id='00000000-0000-0000-0000-0000000000c1'$$);
SELECT public.expect_denied('insert boosted companion', $$INSERT INTO public.arena_companions(user_id,xp) VALUES ('11111111-1111-1111-1111-111111111111',99999)$$);
SELECT public.expect_denied('unlock achievement for self', $$SELECT public.unlock_achievement('11111111-1111-1111-1111-111111111111','x')$$);
SELECT public.expect_denied('award_xp direct', $$SELECT public.award_xp(500,'x')$$);
SELECT public.expect_denied('grant_user_xp direct', $$SELECT public.grant_user_xp('11111111-1111-1111-1111-111111111111',500,'x','y')$$);
RESET ROLE;

-- Trusted server path (service role): unverified claim rejected; verified claim pays once.
SET ROLE service_role;
SELECT public.expect_denied('service claim with no earned progress', $$SELECT * FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')$$);
SELECT public.expect_denied('service claim of not-ready achievement', $$SELECT * FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','achv','')$$);
SELECT public.record_reward_progress_for('11111111-1111-1111-1111-111111111111','set_completion',9,10,'set-a');
SELECT public.expect_denied('service claim of in-progress set', $$SELECT * FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')$$);
SELECT public.record_reward_progress_for('11111111-1111-1111-1111-111111111111','set_completion',10,10,'set-a');
SELECT public.expect_true('verified ready claim pays', (SELECT granted FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')));
SELECT public.expect_true('replay does not pay twice', (SELECT NOT granted FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')));
SELECT public.record_reward_progress_for('11111111-1111-1111-1111-111111111111','set_completion',10,10,'set-a');
SELECT public.expect_true('re-sync cannot reopen claimed reward', (SELECT NOT granted FROM public.claim_reward_for('11111111-1111-1111-1111-111111111111','set_completion','set-a')));
SELECT public.expect_true('exactly one credit ledger row', (SELECT count(*)=1 AND sum(amount)=250 FROM public.credit_transactions WHERE user_id='11111111-1111-1111-1111-111111111111'));
SELECT public.expect_true('exactly one xp grant', (SELECT count(*)=1 FROM public.xp_events WHERE reason='reward'));
SELECT public.settle_sale('00000000-0000-0000-0000-0000000000a1');
SELECT public.expect_true('trusted settlement still marks sold', (SELECT is_sold AND status='sold' FROM public.vault_cards WHERE id='00000000-0000-0000-0000-0000000000a1'));
RESET ROLE;
SELECT 'ALL 0078 SCENARIOS PASSED';
