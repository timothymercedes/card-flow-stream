-- 0077: six remaining scan findings (sold-card rewards, credit minting, story self-approval,
-- stream withdrawal, legacy break-slot insert policy). Additive; no rows deleted.

-- Preflight: required helpers from 0072-0076 must already be live.
DO $pre$
BEGIN
  IF to_regprocedure('public.security_actor_active()') IS NULL
     OR to_regprocedure('public.security_current_staff(public.app_role[])') IS NULL
     OR to_regprocedure('public.claim_break_slots(uuid,integer[])') IS NULL
     OR to_regprocedure('public.award_credits(bigint,text,text,text)') IS NULL
     OR to_regprocedure('public.claim_reward(text,text,text)') IS NULL
     OR to_regprocedure('public.spin_collection_wheel(text,text)') IS NULL THEN
    RAISE EXCEPTION '0077 preflight: prerequisite security functions are missing';
  END IF;
  IF EXISTS (SELECT 1 FROM public.vault_cards WHERE COALESCE(is_sold,false) IS DISTINCT FROM (status = 'sold')) THEN
    RAISE EXCEPTION '0077 preflight: vault sold flags are inconsistent';
  END IF;
END
$pre$;

-- 1. Sold vault cards: sale state is set only by trusted settlement (definer functions / service role).
CREATE OR REPLACE FUNCTION public.security_vault_sale_state_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
DECLARE
  editable constant text[] := ARRAY['showcase_order','visibility'];
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_sold,false) OR NEW.status = 'sold' OR NEW.sold_at IS NOT NULL OR NEW.sold_stream_id IS NOT NULL THEN
      RAISE EXCEPTION 'Sold status is set only by verified sale settlement' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF COALESCE(OLD.is_sold,false) OR OLD.status = 'sold' OR OLD.sold_at IS NOT NULL THEN
    IF (to_jsonb(NEW) - editable) IS DISTINCT FROM (to_jsonb(OLD) - editable) THEN
      RAISE EXCEPTION 'Sold cards are locked' USING ERRCODE = '42501';
    END IF;
  ELSIF COALESCE(NEW.is_sold,false) OR NEW.status = 'sold' OR NEW.sold_at IS NOT NULL
     OR NEW.sold_stream_id IS DISTINCT FROM OLD.sold_stream_id THEN
    RAISE EXCEPTION 'Sold status is set only by verified sale settlement' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS a_security_vault_sale_state ON public.vault_cards;
CREATE TRIGGER a_security_vault_sale_state BEFORE INSERT OR UPDATE ON public.vault_cards
  FOR EACH ROW EXECUTE FUNCTION public.security_vault_sale_state_guard();

-- 2. Credits: award_credits requires a single-use trusted grant set inside the reward RPCs.
CREATE OR REPLACE FUNCTION public.award_credits(_amount bigint, _source text DEFAULT 'reward_claim'::text, _ref_id text DEFAULT NULL::text, _description text DEFAULT NULL::text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  _uid uuid := auth.uid();
  _new_balance bigint;
  _grant text := current_setting('pullbid.trusted_credit_grant', true);
BEGIN
  PERFORM set_config('pullbid.trusted_credit_grant', '', true);
  IF _grant IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Credits can only be granted by verified reward paths' USING ERRCODE = '42501';
  END IF;
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF _source NOT IN ('reward_claim','wheel_spin') OR _amount <= 0 OR _amount > 100000 THEN
    RAISE EXCEPTION 'Invalid credit grant' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.credit_wallets (user_id, balance, lifetime_earned, lifetime_spent)
  VALUES (_uid, _amount, _amount, 0)
  ON CONFLICT (user_id) DO UPDATE SET
    balance = public.credit_wallets.balance + _amount,
    lifetime_earned = public.credit_wallets.lifetime_earned + _amount,
    updated_at = now()
  RETURNING balance INTO _new_balance;
  INSERT INTO public.credit_transactions (user_id, amount, balance_after, source, ref_id, description)
  VALUES (_uid, _amount, _new_balance, _source, _ref_id, _description);
  RETURN _new_balance;
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.award_credits(bigint,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_credits(bigint,text,text,text) TO service_role;

DO $callers$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.claim_reward(text,text,text)'::regprocedure);
  IF position('pullbid.trusted_credit_grant' in d) = 0 THEN
    IF position('_bal := public.award_credits(_def.credits::bigint' in d) = 0 THEN
      RAISE EXCEPTION '0077: claim_reward body differs from reviewed version';
    END IF;
    EXECUTE replace(d, '_bal := public.award_credits(_def.credits::bigint',
      'PERFORM set_config(''pullbid.trusted_credit_grant'', ''on'', true); _bal := public.award_credits(_def.credits::bigint');
  END IF;
  d := pg_get_functiondef('public.spin_collection_wheel(text,text)'::regprocedure);
  IF position('pullbid.trusted_credit_grant' in d) = 0 THEN
    IF position('bal := public.award_credits(chosen.credits::bigint' in d) = 0 THEN
      RAISE EXCEPTION '0077: spin_collection_wheel body differs from reviewed version';
    END IF;
    EXECUTE replace(d, 'bal := public.award_credits(chosen.credits::bigint',
      'PERFORM set_config(''pullbid.trusted_credit_grant'', ''on'', true); bal := public.award_credits(chosen.credits::bigint');
  END IF;
END
$callers$;
REVOKE EXECUTE ON FUNCTION public.spin_collection_wheel(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spin_collection_wheel(text,text) TO authenticated, service_role;

-- Ledger and balances are server-written only; clients never mutate them.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.credit_wallets, public.credit_transactions FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.security_credit_ledger_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user IN ('authenticated','anon') THEN
    RAISE EXCEPTION 'Credit ledger is append-only' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$fn$;
DROP TRIGGER IF EXISTS a_security_credit_ledger_append_only ON public.credit_transactions;
CREATE TRIGGER a_security_credit_ledger_append_only BEFORE UPDATE OR DELETE ON public.credit_transactions
  FOR EACH ROW EXECUTE FUNCTION public.security_credit_ledger_append_only();

-- 3. Stories: submitters never choose moderation outcome; new client rows start pending.
ALTER TABLE public.stories ALTER COLUMN moderation_status SET DEFAULT 'pending';
CREATE OR REPLACE FUNCTION public.security_story_moderation_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user NOT IN ('authenticated','anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.moderation_status := 'pending';
    NEW.moderation_reason := NULL;
    NEW.moderation_category := NULL;
  ELSIF (NEW.moderation_status IS DISTINCT FROM OLD.moderation_status
      OR NEW.moderation_reason IS DISTINCT FROM OLD.moderation_reason
      OR NEW.moderation_category IS DISTINCT FROM OLD.moderation_category)
    AND NOT (public.security_actor_active()
      AND public.security_current_staff(ARRAY['owner','admin','moderator']::public.app_role[])
      AND OLD.user_id IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Only reviewers can change story moderation' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS a_security_story_moderation ON public.stories;
CREATE TRIGGER a_security_story_moderation BEFORE INSERT OR UPDATE ON public.stories
  FOR EACH ROW EXECUTE FUNCTION public.security_story_moderation_guard();

-- 4. Stream collaboration: withdrawing an accepted invite/request revokes the derived moderator grant.
CREATE OR REPLACE FUNCTION public.security_collab_revoke_on_withdraw()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $fn$
DECLARE
  uid uuid;
BEGIN
  IF OLD.status IS DISTINCT FROM 'accepted' THEN RETURN COALESCE(NEW, OLD); END IF;
  IF TG_OP = 'UPDATE' AND NEW.status = 'accepted' THEN RETURN NEW; END IF;
  uid := CASE WHEN TG_TABLE_NAME = 'stream_collab_invites' THEN (to_jsonb(OLD)->>'invitee_id')::uuid
              ELSE (to_jsonb(OLD)->>'requester_id')::uuid END;
  IF NOT EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id = OLD.stream_id AND i.invitee_id = uid AND i.status = 'accepted' AND i.id <> OLD.id)
     AND NOT EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id = OLD.stream_id AND j.requester_id = uid AND j.status = 'accepted' AND j.id <> OLD.id) THEN
    UPDATE public.stream_moderators SET grant_source = 'revoked'
     WHERE stream_id = OLD.stream_id AND mod_user_id = uid AND grant_source IN ('collaboration','legacy_unverified');
  END IF;
  RETURN COALESCE(NEW, OLD);
END
$fn$;
REVOKE EXECUTE ON FUNCTION public.security_collab_revoke_on_withdraw() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS z_security_collab_invite_revoke ON public.stream_collab_invites;
CREATE TRIGGER z_security_collab_invite_revoke AFTER UPDATE OR DELETE ON public.stream_collab_invites
  FOR EACH ROW EXECUTE FUNCTION public.security_collab_revoke_on_withdraw();
DROP TRIGGER IF EXISTS z_security_collab_join_revoke ON public.stream_collab_join_requests;
CREATE TRIGGER z_security_collab_join_revoke AFTER UPDATE OR DELETE ON public.stream_collab_join_requests
  FOR EACH ROW EXECUTE FUNCTION public.security_collab_revoke_on_withdraw();

-- Re-acceptance restores a revoked collaboration grant (never upgrades manual grants).
CREATE OR REPLACE FUNCTION public.collab_invite_apply_accept()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
DECLARE av text;
BEGIN
  IF NEW.status='accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,mod_username,grant_source)
    VALUES(NEW.stream_id,NEW.host_id,NEW.invitee_id,NEW.invitee_username,'collaboration')
    ON CONFLICT (stream_id, mod_user_id) DO UPDATE SET grant_source='collaboration'
      WHERE public.stream_moderators.grant_source='revoked' AND public.stream_moderators.host_id=EXCLUDED.host_id;
    SELECT avatar_url INTO av FROM public.profiles WHERE id=NEW.invitee_id;
    INSERT INTO public.stream_collab_participants(stream_id,user_id,username,avatar_url)
    VALUES(NEW.stream_id,NEW.invitee_id,NEW.invitee_username,av) ON CONFLICT DO NOTHING;
    NEW.responded_at:=now();
  ELSIF NEW.status='declined' AND OLD.status IS DISTINCT FROM 'declined' THEN NEW.responded_at:=now(); END IF;
  RETURN NEW;
END
$fn$;
CREATE OR REPLACE FUNCTION public.collab_join_request_apply_accept()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $fn$
BEGIN
  IF NEW.status='accepted' AND OLD.status IS DISTINCT FROM 'accepted' THEN
    INSERT INTO public.stream_moderators(stream_id,host_id,mod_user_id,mod_username,grant_source)
    VALUES(NEW.stream_id,NEW.host_id,NEW.requester_id,NEW.requester_username,'collaboration')
    ON CONFLICT (stream_id, mod_user_id) DO UPDATE SET grant_source='collaboration'
      WHERE public.stream_moderators.grant_source='revoked' AND public.stream_moderators.host_id=EXCLUDED.host_id;
    INSERT INTO public.stream_collab_participants(stream_id,user_id,username,avatar_url)
    VALUES(NEW.stream_id,NEW.requester_id,NEW.requester_username,NEW.requester_avatar_url) ON CONFLICT DO NOTHING;
    NEW.responded_at:=now();
  ELSIF NEW.status='declined' AND OLD.status IS DISTINCT FROM 'declined' THEN NEW.responded_at:=now(); END IF;
  RETURN NEW;
END
$fn$;

-- Hosts cannot accept on an invitee's behalf; they may only renew (pending) or cancel.
CREATE OR REPLACE FUNCTION public.security_collab_host_transition_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $fn$
BEGIN
  IF current_user IN ('authenticated','anon') AND auth.uid() = NEW.host_id
     AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status NOT IN ('pending','cancelled') THEN
    RAISE EXCEPTION 'Only the invitee can accept or decline' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS b_security_collab_host_transition ON public.stream_collab_invites;
CREATE TRIGGER b_security_collab_host_transition BEFORE UPDATE ON public.stream_collab_invites
  FOR EACH ROW EXECUTE FUNCTION public.security_collab_host_transition_guard();

-- Existing collaboration grants whose invitation/request is no longer accepted are revoked now.
UPDATE public.stream_moderators m SET grant_source = 'revoked'
 WHERE m.grant_source IN ('collaboration','legacy_unverified')
   AND NOT EXISTS (SELECT 1 FROM public.stream_collab_invites i WHERE i.stream_id = m.stream_id AND i.invitee_id = m.mod_user_id AND i.status = 'accepted')
   AND NOT EXISTS (SELECT 1 FROM public.stream_collab_join_requests j WHERE j.stream_id = m.stream_id AND j.requester_id = m.mod_user_id AND j.status = 'accepted');

-- 5. Break slots: the legacy direct-insert policy is retired; claims go only through claim_break_slots.
DROP POLICY IF EXISTS "Buyers claim break slot with paid order" ON public.break_slots;

-- Postflight
DO $post$
BEGIN
  IF has_function_privilege('authenticated', 'public.award_credits(bigint,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION '0077 postflight: award_credits still callable by clients';
  END IF;
  IF position('pullbid.trusted_credit_grant' in pg_get_functiondef('public.claim_reward(text,text,text)'::regprocedure)) = 0
     OR position('pullbid.trusted_credit_grant' in pg_get_functiondef('public.spin_collection_wheel(text,text)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION '0077 postflight: reward callers not updated';
  END IF;
  IF has_table_privilege('authenticated', 'public.credit_wallets', 'UPDATE') OR has_table_privilege('authenticated', 'public.credit_transactions', 'INSERT') THEN
    RAISE EXCEPTION '0077 postflight: credit tables still client-writable';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='break_slots' AND cmd='INSERT' AND permissive='PERMISSIVE') THEN
    RAISE EXCEPTION '0077 postflight: permissive break slot insert policy remains';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='a_security_vault_sale_state')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='a_security_story_moderation')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='z_security_collab_invite_revoke') THEN
    RAISE EXCEPTION '0077 postflight: guard triggers missing';
  END IF;
END
$post$;
