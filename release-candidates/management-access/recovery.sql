-- Switches the package off. No record is removed: nothing here ever stored rows of its own.
DROP TRIGGER IF EXISTS trg_roles_end_privileged_sessions ON public.user_roles;
DROP TRIGGER IF EXISTS trg_suspension_end_privileged_sessions ON public.user_suspensions;
DO $$ DECLARE _t text; BEGIN
  FOREACH _t IN ARRAY ARRAY['moderation_reports','user_reports','support_tickets','support_ticket_messages','admin_action_log','username_history','store_name_history','user_suspensions','security_events','staff_private_access_log'] LOOP
    IF to_regclass('public.' || _t) IS NOT NULL THEN EXECUTE format('DROP TRIGGER IF EXISTS trg_management_record_keep ON public.%I', _t); END IF;
  END LOOP; END $$;
DROP FUNCTION IF EXISTS public.management_end_privileged_sessions();
DROP FUNCTION IF EXISTS public.management_record_keep();
DROP FUNCTION IF EXISTS public.notify_official(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.is_management_follow(uuid, uuid);
DROP FUNCTION IF EXISTS public.management_followers(uuid);
DROP FUNCTION IF EXISTS public.management_follow_managers();
