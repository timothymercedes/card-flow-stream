-- Rehearsal only: stand-ins for what the live site already has, and invented members.
DO $d$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND tgfoid = 'public.notifications_validate_insert'::regproc) THEN
    CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
  END IF;
END $d$;
INSERT INTO auth.users(id) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000aa'), ('bbbbbbbb-0000-4000-8000-0000000000bb'), ('cccccccc-0000-4000-8000-0000000000cc'),
  ('dddddddd-0000-4000-8000-0000000000dd'), ('eeeeeeee-0000-4000-8000-0000000000ee'), ('ffffffff-0000-4000-8000-0000000000ff'),
  ('11111111-0000-4000-8000-000000000011'), ('22222222-0000-4000-8000-000000000022'), ('33333333-0000-4000-8000-000000000033'),
  ('99999999-0000-4000-8000-000000000099');
INSERT INTO auth.users(id, banned_until) VALUES ('88888888-0000-4000-8000-000000000088', now() + interval '30 days');
INSERT INTO public.profiles(id, username, is_demo) VALUES
  ('aaaaaaaa-0000-4000-8000-0000000000aa', 'ann', false), ('bbbbbbbb-0000-4000-8000-0000000000bb', 'bob', false),
  ('cccccccc-0000-4000-8000-0000000000cc', 'cat', false), ('dddddddd-0000-4000-8000-0000000000dd', 'dee', false),
  ('eeeeeeee-0000-4000-8000-0000000000ee', 'eve', false), ('ffffffff-0000-4000-8000-0000000000ff', 'fay', false),
  ('11111111-0000-4000-8000-000000000011', 'gil', false), ('22222222-0000-4000-8000-000000000022', 'hal', false),
  ('33333333-0000-4000-8000-000000000033', 'sam', false), ('99999999-0000-4000-8000-000000000099', 'boss', false),
  ('88888888-0000-4000-8000-000000000088', 'xed', false);
INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users;
INSERT INTO public.user_roles(user_id, role) VALUES ('99999999-0000-4000-8000-000000000099', 'owner');
-- eve blocked ann; gil and hal follow ann (ann follows neither back).
INSERT INTO public.user_blocks(blocker_id, blocked_id) VALUES ('eeeeeeee-0000-4000-8000-0000000000ee', 'aaaaaaaa-0000-4000-8000-0000000000aa');
INSERT INTO public.follows(follower_id, followee_id) VALUES
  ('11111111-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-0000000000aa'),
  ('22222222-0000-4000-8000-000000000022', 'aaaaaaaa-0000-4000-8000-0000000000aa');
-- gil lets only people he follows add him; hal requires following each other.
