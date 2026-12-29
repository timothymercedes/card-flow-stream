-- What the label rehearsal adds to the shared practice setup: members read and update their own orders as on live.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Order participants view" ON public.orders FOR SELECT TO authenticated USING (buyer_id = (SELECT auth.uid()) OR seller_id = (SELECT auth.uid()));
CREATE POLICY "Sellers update orders" ON public.orders FOR UPDATE TO authenticated USING (seller_id = (SELECT auth.uid())) WITH CHECK (seller_id = (SELECT auth.uid()));
GRANT SELECT, UPDATE ON public.orders TO authenticated;
GRANT SELECT, UPDATE ON public.orders TO service_role;
-- 21 unverified with a label, 22 verified later, 23 shipped by the carrier notice, 24 closed, 25 sold by an administrator, 26 unlocked.
SELECT mk(21,1,2,'paid','pending',now()+interval '2 days');
SELECT mk(22,1,2,'paid','pending',now()+interval '2 days');
SELECT mk(23,1,2,'paid','pending',now()+interval '2 days');
SELECT mk(24,1,2,'paid','pending',now()+interval '2 days');
SELECT mk(25,1,3,'paid','pending',now()+interval '2 days');
SELECT mk(26,1,2,'paid','pending',now()+interval '2 days');
UPDATE orders SET label_url='https://easypost-files.example/label-'||order_number||'.pdf', label_purchased_at=now(), tracking_number='9400'||order_number WHERE order_number IN ('TEST-21','TEST-22','TEST-23','TEST-24','TEST-25','TEST-26');
CREATE FUNCTION public.vault(_n int) RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN (SELECT label_url FROM order_label_files WHERE order_id = ('00000000-0000-4000-8000-0000000001'||lpad(_n::text,2,'0'))::uuid); END $$;
CREATE FUNCTION public.onorder(_n int) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT label_url FROM orders WHERE order_number = 'TEST-'||_n $$;
