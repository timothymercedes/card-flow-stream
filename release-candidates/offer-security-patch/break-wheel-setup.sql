-- Live rules read Dec 8; isolated fixture only. No live rows.
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner reads full stream" ON public.live_streams FOR SELECT USING(auth.uid()=seller_id);
CREATE POLICY "Owner updates stream" ON public.live_streams FOR UPDATE USING(auth.uid()=seller_id);
CREATE POLICY "Sellers create streams" ON public.live_streams FOR INSERT WITH CHECK(auth.uid()=seller_id);
CREATE TRIGGER security_break_reveal BEFORE UPDATE ON public.live_streams FOR EACH ROW EXECUTE FUNCTION public.security_break_reveal_guard();
CREATE TRIGGER security_break_identity BEFORE INSERT OR UPDATE ON public.break_slots FOR EACH ROW EXECUTE FUNCTION public.security_break_identity_guard();
ALTER TABLE public.break_slots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Break reservations only through owner RPC" ON public.break_slots FOR INSERT TO authenticated WITH CHECK(false);
CREATE POLICY "Host updates break slots" ON public.break_slots FOR UPDATE USING(EXISTS(SELECT 1 FROM public.live_streams s WHERE s.id=break_slots.stream_id AND s.seller_id=auth.uid()));
CREATE POLICY "Host reads break slots fixture" ON public.break_slots FOR SELECT USING(EXISTS(SELECT 1 FROM public.live_streams s WHERE s.id=break_slots.stream_id AND s.seller_id=auth.uid()));
SET session_replication_role=replica;
INSERT INTO public.live_streams(id,seller_id,title,status,mode,stream_type,break_characters,break_slot_count,break_slot_prefix) VALUES
('00000000-0000-0000-0000-00000000ba01','00000000-0000-0000-0000-000000000005','break paid','ended','auction','auction','["A","B","C"]',3,'#'),
('00000000-0000-0000-0000-00000000ba02','00000000-0000-0000-0000-000000000005','break preview','ended','auction','auction','["A","B"]',2,'#'),
('00000000-0000-0000-0000-00000000ba03','00000000-0000-0000-0000-000000000005','break unpaid','ended','auction','auction','["A","B"]',2,'#'),
('00000000-0000-0000-0000-00000000ba04','00000000-0000-0000-0000-000000000005','break race','ended','auction','auction','["A","B"]',2,'#'),
('00000000-0000-0000-0000-00000000ba05','00000000-0000-0000-0000-000000000005','break refunded','ended','auction','auction','["A","B"]',2,'#');
INSERT INTO public.orders(id,buyer_id,seller_id,stream_id,title,amount,ship_name,ship_address,ship_city,ship_zip,status,payment_status,paid_at) VALUES
('00000000-0000-0000-0000-00000000bb01','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000ba01','paid slot',10,'n','a','c','z','pending','paid',now()),
('00000000-0000-0000-0000-00000000bb02','00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000ba01','unpaid slot',10,'n','a','c','z','pending','awaiting_payment',NULL),
('00000000-0000-0000-0000-00000000bb03','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000ba03','unpaid only',10,'n','a','c','z','pending','awaiting_payment',NULL),
('00000000-0000-0000-0000-00000000bb05','00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-00000000ba05','refund midspin',10,'n','a','c','z','pending','paid',now());
INSERT INTO public.break_slots(stream_id,buyer_id,buyer_username,amount,slot_number,character_label,order_id) VALUES
('00000000-0000-0000-0000-00000000ba01','00000000-0000-0000-0000-000000000006','FAKE NAME',10,1,'A','00000000-0000-0000-0000-00000000bb01'),
('00000000-0000-0000-0000-00000000ba01','00000000-0000-0000-0000-000000000008','stranger',10,2,'B','00000000-0000-0000-0000-00000000bb02'),
('00000000-0000-0000-0000-00000000ba03','00000000-0000-0000-0000-000000000006','buyerx',10,1,'A','00000000-0000-0000-0000-00000000bb03'),
('00000000-0000-0000-0000-00000000ba05','00000000-0000-0000-0000-000000000006','buyerx',10,1,'A','00000000-0000-0000-0000-00000000bb05');
SET session_replication_role=origin;
