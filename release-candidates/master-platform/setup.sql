-- Rehearsal-only. Mirrors the live row rules read (read-only) on Dec 8 2026 for the tables these candidates touch.
ALTER TABLE public.vault_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Vault visible per owner setting" ON public.vault_cards FOR SELECT TO public USING (public.can_view_vault_owner(user_id, auth.uid()));
CREATE POLICY "Vault per-card privacy restriction" ON public.vault_cards AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (user_id = auth.uid() OR public.social_audience_visible(user_id, visibility));
CREATE POLICY "Users update own vault" ON public.vault_cards FOR UPDATE TO public USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
ALTER TABLE public.platform_revenue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner read platform revenue" ON public.platform_revenue FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner'));
ALTER TABLE public.bazaar_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Buyer or admin reads bazaar orders" ON public.bazaar_orders FOR SELECT TO authenticated USING (buyer_id = auth.uid() OR public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
DO $d$ BEGIN
  IF to_regprocedure('public.notifications_validate_insert()') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.notifications'::regclass AND NOT tgisinternal) THEN
    CREATE TRIGGER trg_notifications_validate BEFORE INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_validate_insert();
  END IF;
END $d$;
