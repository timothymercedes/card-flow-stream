-- Synthetic legacy rows shaped like actual Main disputes (Main has 0 real rows).
INSERT INTO public.profiles SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'fixture-'||i FROM generate_series(1,10) i;
INSERT INTO public.user_roles(user_id,role) SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,CASE WHEN i=10 THEN 'owner'::public.app_role ELSE 'admin'::public.app_role END FROM generate_series(3,10) i;
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,payment_status)
VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','Fixture order',20,'F','1 Test','Town','00000','paid');
INSERT INTO public.disputes(id,order_id,reporter_id,reporter_username,reported_user_id,reason,description,evidence_urls,status,messages,lifecycle_status,amount_cents,resolution_note,created_at,updated_at)
VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','fixture-buyer','00000000-0000-0000-0000-000000000002','not_received','Historical fixture, not a customer record',ARRAY['00000000-0000-0000-0000-000000000001/x.jpg'],'investigating','[{"body":"hi"}]','under_review',2000,'note','2026-01-01T00:00:00Z','2026-01-02T00:00:00Z'),
       ('20000000-0000-0000-0000-000000000002',NULL,'00000000-0000-0000-0000-000000000001','stripe',NULL,'stripe_chargeback:fraudulent','Stripe chargeback fixture',NULL,'open','[]','opened',1500,NULL,'2026-02-01T00:00:00Z','2026-02-01T00:00:00Z');
UPDATE public.disputes SET stripe_dispute_id='dp_fixture' WHERE id='20000000-0000-0000-0000-000000000002';
