-- Undo apply.sql. Addresses are put back on their orders before the archive is removed.
DROP TRIGGER IF EXISTS zzz_orders_archive_address ON public.orders;
UPDATE public.orders o SET ship_name = a.ship_name, ship_address = a.ship_address, ship_city = a.ship_city, ship_zip = a.ship_zip
FROM public.order_address_archive a WHERE a.order_id = o.id;
DROP FUNCTION IF EXISTS public.orders_archive_address();
DROP TABLE IF EXISTS public.order_address_archive;

DROP TRIGGER IF EXISTS graded_cards_ownership_guard ON public.graded_cards;
DROP FUNCTION IF EXISTS public.graded_cards_ownership_guard();
GRANT SELECT, INSERT, UPDATE, DELETE ON public.graded_cards TO anon, authenticated;
DROP POLICY IF EXISTS "graded cards owner insert" ON public.graded_cards;
CREATE POLICY "graded cards owner insert" ON public.graded_cards FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "graded cards owner update" ON public.graded_cards;
CREATE POLICY "graded cards owner update" ON public.graded_cards FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
