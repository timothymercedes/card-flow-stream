-- Personal blocking apart from official management access (work package 1, item 11; Owner correction Dec 11 2026).
-- REVIEW CANDIDATE: not applied to the live database. Safe to run twice. Changes no table, column, policy or row.

-- The platform's own official accounts (for example @pullbidlive). These, and only these, can never be blocked.
CREATE OR REPLACE FUNCTION public.is_official_account(_user_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
  SELECT EXISTS (SELECT 1 FROM public.platform_accounts a WHERE a.user_id = _user_id)
$$;
REVOKE ALL ON FUNCTION public.is_official_account(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_official_account(uuid) TO authenticated, service_role;

-- 1. A member may block a staff member's personal account like any other member. Before this every staff account
--    was unblockable, while the official account (which holds no staff role) could be blocked.
CREATE OR REPLACE FUNCTION public.user_blocks_protect_admins() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.blocker_id = NEW.blocked_id THEN
    RAISE EXCEPTION 'Cannot block yourself';
  END IF;
  IF public.is_official_account(NEW.blocked_id) THEN
    RAISE EXCEPTION 'Official PullBid Live accounts cannot be blocked';
  END IF;
  RETURN NEW;
END;
$function$;

-- 2. A block never hides content from a staff member who is working: signed in to the staff area with their personal
--    access code in this same session (staff_code_unlocked, which is false for suspended or removed staff and for
--    every other session of theirs). Outside the staff area a staff member's account is an ordinary account and the
--    block applies in both directions. This waives the block only; every privacy rule (private profiles,
--    followers-only posts, private Vault items, private messages) is decided by other rules and is untouched.
--    Official accounts' own content stays visible to everyone.
CREATE OR REPLACE FUNCTION public.social_users_unblocked(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT _owner=auth.uid()
    OR NOT EXISTS (SELECT 1 FROM public.user_blocks b WHERE (b.blocker_id=_owner AND b.blocked_id=auth.uid()) OR (b.blocker_id=auth.uid() AND b.blocked_id=_owner))
    OR public.is_official_account(_owner)
    OR public.staff_code_unlocked()
$function$;

-- Unchanged on purpose: comm_users_blocked. Private messages, calls, group invitations and message reactions
-- between a member and a staff member's personal account honour a block in both directions. Official contact uses
-- support tickets, dispute threads and official notices, none of which consult blocks.
