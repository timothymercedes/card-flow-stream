-- Invented accounts: Owner (a), Admin (b), Moderator (c), Support (d) and an ordinary member (e). Roles began 30 days ago.
INSERT INTO auth.users(id, email) SELECT ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@test.invalid' FROM unnest(ARRAY['a','b','c','d','e']) x ON CONFLICT DO NOTHING;
INSERT INTO public.user_roles(user_id, role, created_at) VALUES
 ('00000000-0000-0000-0000-00000000000a', 'owner', now() - interval '30 days'), ('00000000-0000-0000-0000-00000000000b', 'admin', now() - interval '30 days'),
 ('00000000-0000-0000-0000-00000000000c', 'moderator', now() - interval '30 days'), ('00000000-0000-0000-0000-00000000000d', 'support', now() - interval '30 days'),
 ('00000000-0000-0000-0000-00000000000e', 'user', now() - interval '30 days');
