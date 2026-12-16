ALTER POLICY "Users view own tickets" ON public.support_tickets
  USING ((auth.uid() = user_id) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role) OR public.has_role(auth.uid(), 'support'::public.app_role));

ALTER POLICY "Users update own tickets, staff updates any" ON public.support_tickets
  USING ((auth.uid() = user_id) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role) OR public.has_role(auth.uid(), 'support'::public.app_role));

ALTER POLICY "Ticket parties view messages" ON public.support_ticket_messages
  USING ((EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = support_ticket_messages.ticket_id AND t.user_id = auth.uid())) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role) OR public.has_role(auth.uid(), 'support'::public.app_role));

ALTER POLICY "Ticket parties send messages" ON public.support_ticket_messages
  WITH CHECK ((sender_id = auth.uid()) AND ((EXISTS (SELECT 1 FROM public.support_tickets t WHERE t.id = support_ticket_messages.ticket_id AND t.user_id = auth.uid())) OR public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'moderator'::public.app_role) OR public.has_role(auth.uid(), 'support'::public.app_role)));