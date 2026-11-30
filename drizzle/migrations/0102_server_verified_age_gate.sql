CREATE OR REPLACE FUNCTION public.is_server_age_verified(_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _uid
    AND (p.verification_status = 'approved' OR p.stripe_charges_enabled = true));
$$;
REVOKE EXECUTE ON FUNCTION public.is_server_age_verified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_server_age_verified(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.zz_sync_server_age_verified()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.age_verified := (NEW.verification_status = 'approved' OR COALESCE(NEW.stripe_charges_enabled, false));
  IF NEW.age_verified THEN
    NEW.age_verified_at := COALESCE(NEW.age_verified_at, now());
  ELSE
    NEW.age_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS zz_sync_server_age_verified ON public.profiles;
CREATE TRIGGER zz_sync_server_age_verified BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.zz_sync_server_age_verified();

UPDATE public.profiles SET age_verified = (verification_status = 'approved' OR COALESCE(stripe_charges_enabled,false))
WHERE age_verified IS DISTINCT FROM (verification_status = 'approved' OR COALESCE(stripe_charges_enabled,false));

CREATE OR REPLACE FUNCTION public.accept_required_legal_documents(_version text DEFAULT '1.0', _user_agent text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _accepted_at timestamptz := now();
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  INSERT INTO public.legal_acceptances (user_id, document_type, version, user_agent, accepted_at)
  VALUES
    (_uid, 'age_18_plus', _version, _user_agent, _accepted_at),
    (_uid, 'tos', _version, _user_agent, _accepted_at),
    (_uid, 'privacy', _version, _user_agent, _accepted_at),
    (_uid, 'community_guidelines', _version, _user_agent, _accepted_at)
  ON CONFLICT (user_id, document_type, version) DO UPDATE
    SET user_agent = COALESCE(EXCLUDED.user_agent, public.legal_acceptances.user_agent),
        accepted_at = COALESCE(public.legal_acceptances.accepted_at, EXCLUDED.accepted_at);
  UPDATE public.profiles
  SET tos_accepted = true,
      tos_accepted_at = COALESCE(tos_accepted_at, _accepted_at),
      guidelines_accepted = true,
      guidelines_accepted_at = COALESCE(guidelines_accepted_at, _accepted_at),
      agreements_version = _version,
      agreements_completed_at = COALESCE(agreements_completed_at, _accepted_at),
      agreements_review_required = false
  WHERE id = _uid;
  RETURN jsonb_build_object('age_attested', true, 'age_verified', public.is_server_age_verified(_uid),
    'tos_accepted', true, 'guidelines_accepted', true, 'agreements_version', _version, 'agreements_completed_at', _accepted_at);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.accept_required_legal_documents(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_required_legal_documents(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.collab_invite_verified_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_server_age_verified(NEW.invitee_id) THEN
    RAISE EXCEPTION 'Only verified 18+ users can be invited to collab';
  END IF;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.collab_join_verified_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_server_age_verified(NEW.requester_id) THEN
    RAISE EXCEPTION 'Only verified 18+ users can request to collab';
  END IF;
  RETURN NEW;
END;
$$;