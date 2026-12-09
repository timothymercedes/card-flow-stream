-- Rehearsal only: the structure snapshot carries access rules and triggers for orders only, so the private
-- message rules that are live today are recreated here exactly, so that refusals are tested against them.
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Auth users send DM" ON public.direct_messages FOR INSERT WITH CHECK (auth.uid() = sender_id);
CREATE POLICY "DM participants view" ON public.direct_messages FOR SELECT USING ((auth.uid() = sender_id) OR (auth.uid() = recipient_id));
CREATE POLICY "Recipient marks read" ON public.direct_messages FOR UPDATE USING (auth.uid() = recipient_id);
CREATE TRIGGER trg_direct_messages_guard_update BEFORE UPDATE ON public.direct_messages FOR EACH ROW EXECUTE FUNCTION public.direct_messages_guard_update();
ALTER TABLE public.user_messaging_prefs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members manage own messaging privacy" ON public.user_messaging_prefs FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
