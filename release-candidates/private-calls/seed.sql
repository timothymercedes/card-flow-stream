-- Invented accounts only: Owner (a), Admin (b), verified members c–n, and one unverified member (x).
INSERT INTO auth.users(id, email) SELECT ('00000000-0000-0000-0000-00000000000' || x)::uuid, x || '@test.invalid' FROM unnest(ARRAY['a','b','c','d','e','f','1','2','3','4','5','6','7','8','9']) x ON CONFLICT DO NOTHING;
INSERT INTO public.profiles(id, username) SELECT ('00000000-0000-0000-0000-00000000000' || x)::uuid, 'Member_' || x FROM unnest(ARRAY['a','b','c','d','e','f','1','2','3','4','5','6','7','8','9']) x ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username;
UPDATE public.profiles SET verification_status = 'approved' WHERE id <> '00000000-0000-0000-0000-000000000009';
INSERT INTO public.user_roles(user_id, role) VALUES ('00000000-0000-0000-0000-00000000000a','owner'), ('00000000-0000-0000-0000-00000000000b','admin');
INSERT INTO public.notification_preferences(user_id) SELECT id FROM auth.users ON CONFLICT DO NOTHING;
-- A group chat owned by c with eleven active members (c, d, e, f, 1–7); 8 is not a member.
INSERT INTO public.chat_groups(id, name, created_by, owner_id) VALUES ('99999999-0000-0000-0000-000000000001', 'Rehearsal group', '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c');
INSERT INTO public.chat_group_members(group_id, user_id, role, status, joined_at)
  SELECT '99999999-0000-0000-0000-000000000001', ('00000000-0000-0000-0000-00000000000' || x)::uuid, CASE WHEN x = 'c' THEN 'owner' ELSE 'member' END, 'active', now() - (10 - ord) * interval '1 minute'
  FROM unnest(ARRAY['c','d','e','f','1','2','3','4','5','6','7']) WITH ORDINALITY AS u(x, ord);
