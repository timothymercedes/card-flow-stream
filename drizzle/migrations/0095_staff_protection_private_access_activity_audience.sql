CREATE OR REPLACE FUNCTION public.is_staff_member(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('owner','admin','moderator','support'))
$$;

CREATE OR REPLACE FUNCTION public.user_blocks_protect_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.blocker_id = NEW.blocked_id THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;
  IF public.is_staff_member(NEW.blocked_id) THEN
    RAISE EXCEPTION 'Staff members cannot be blocked';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.stream_user_bans_protect_admins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.is_staff_member(NEW.banned_user_id) THEN
    RAISE EXCEPTION 'Staff members cannot be banned';
  END IF;
  IF NEW.banned_user_id = NEW.banned_by THEN
    RAISE EXCEPTION 'Cannot ban yourself';
  END IF;
  RETURN NEW;
END;
$$;

DELETE FROM public.user_blocks WHERE public.is_staff_member(blocked_id);
DELETE FROM public.stream_user_bans WHERE public.is_staff_member(banned_user_id);

ALTER TABLE public.personal_social_identities
  ADD COLUMN IF NOT EXISTS activity_audience text NOT NULL DEFAULT 'public';
ALTER TABLE public.personal_social_identities
  ADD CONSTRAINT personal_social_identities_activity_audience_chk
  CHECK (activity_audience IN ('public','followers','friends','only_me'));

CREATE TABLE public.staff_private_access_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  staff_username text,
  staff_role text NOT NULL,
  target_user_id uuid NOT NULL,
  target_username text,
  page text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.staff_private_access_log TO authenticated;
GRANT ALL ON public.staff_private_access_log TO service_role;
ALTER TABLE public.staff_private_access_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads staff private access log"
  ON public.staff_private_access_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'));
CREATE INDEX staff_private_access_log_staff_target_idx ON public.staff_private_access_log (staff_id, target_user_id);
CREATE INDEX staff_private_access_log_created_idx ON public.staff_private_access_log (created_at DESC);