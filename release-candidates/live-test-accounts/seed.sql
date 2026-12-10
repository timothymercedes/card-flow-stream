-- Invented accounts: Owner (a), Admin (b), Moderator (c), member (e) and member (f).
INSERT INTO auth.users(id, email) SELECT ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@test.invalid' FROM unnest(ARRAY['a','b','c','e','f']) x ON CONFLICT DO NOTHING;
INSERT INTO public.profiles(id, username) SELECT ('00000000-0000-0000-0000-00000000000' || x)::uuid, 'Member_' || x FROM unnest(ARRAY['a','b','c','e','f']) x ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username;
INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-00000000000a','owner'), ('00000000-0000-0000-0000-00000000000b','admin'), ('00000000-0000-0000-0000-00000000000c','moderator');
