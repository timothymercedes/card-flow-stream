-- Rehearsal-only stand-ins. Mirrors the live role table rules read (read-only) on Dec 6 2026.
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Privileged view all roles" ON public.user_roles FOR SELECT USING (public.has_role(auth.uid(),'owner') OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Users view own roles" ON public.user_roles FOR SELECT USING (auth.uid() = user_id OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "Role inserts require protected RPC" ON public.user_roles FOR INSERT TO authenticated WITH CHECK (false);
CREATE POLICY "Role updates require protected RPC" ON public.user_roles FOR UPDATE TO authenticated USING (false) WITH CHECK (false);
CREATE POLICY "Role deletes require protected RPC" ON public.user_roles FOR DELETE TO authenticated USING (false);
CREATE TRIGGER trg_protect_owner_role BEFORE UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.protect_owner_role();
-- people: a owner, 9 admin, b moderator, c support, 8 ordinary member, d suspended administrator
INSERT INTO auth.users(id) SELECT ('00000000-0000-0000-0000-00000000000'||x)::uuid FROM unnest(ARRAY['a','9','b','c','8','d']) x;
INSERT INTO public.user_roles(user_id, role) VALUES
 ('00000000-0000-0000-0000-00000000000a','owner'),('00000000-0000-0000-0000-000000000009','admin'),
 ('00000000-0000-0000-0000-00000000000b','moderator'),('00000000-0000-0000-0000-00000000000c','support'),
 ('00000000-0000-0000-0000-000000000008','user'),('00000000-0000-0000-0000-00000000000d','admin');
INSERT INTO public.user_suspensions(user_id, username, reason, by_admin_id) VALUES ('00000000-0000-0000-0000-00000000000d','suspended','test','00000000-0000-0000-0000-00000000000a');
