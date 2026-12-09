SET session_replication_role = replica;
INSERT INTO auth.users(id, email) VALUES ('aaaaaaaa-0000-4000-8000-00000000a001', 'gateopen@example.test'), ('aaaaaaaa-0000-4000-8000-00000000a002', 'gateclosed@example.test');
INSERT INTO public.profiles(id, username, is_demo) VALUES ('aaaaaaaa-0000-4000-8000-00000000a001', 'gateopen', false), ('aaaaaaaa-0000-4000-8000-00000000a002', 'gateclosed', false);
INSERT INTO public.vault_settings(user_id, visibility) VALUES ('aaaaaaaa-0000-4000-8000-00000000a001', 'public'), ('aaaaaaaa-0000-4000-8000-00000000a002', 'private');
SET session_replication_role = DEFAULT;
