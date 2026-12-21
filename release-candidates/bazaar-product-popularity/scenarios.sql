SELECT public.t('Applying the candidate adds no product, order or link rows', (SELECT count(*)=0 FROM public.bazaar_products) AND (SELECT count(*)=0 FROM public.bazaar_order_items) AND (SELECT count(*)=0 FROM public.bazaar_supplier_product_links));
SELECT public.t('View table has row security', (SELECT relrowsecurity FROM pg_class WHERE oid='public.bazaar_product_view_days'::regclass));
SELECT public.t('View table has no anonymous or member grant', NOT has_table_privilege('anon','public.bazaar_product_view_days','SELECT') AND NOT has_table_privilege('authenticated','public.bazaar_product_view_days','INSERT'));
SELECT public.t('Service can maintain view totals', has_table_privilege('service_role','public.bazaar_product_view_days','SELECT') AND has_table_privilege('service_role','public.bazaar_product_view_days','INSERT'));
SELECT public.t('Recording is security definer', (SELECT prosecdef FROM pg_proc WHERE oid='public.record_bazaar_product_view(uuid)'::regprocedure));
SELECT public.t('Ranking is service only', NOT has_function_privilege('anon','public.bazaar_popular_product_ids(uuid,integer,integer)','EXECUTE') AND NOT has_function_privilege('authenticated','public.bazaar_popular_product_ids(uuid,integer,integer)','EXECUTE') AND has_function_privilege('service_role','public.bazaar_popular_product_ids(uuid,integer,integer)','EXECUTE'));

INSERT INTO public.bazaar_stores VALUES
 ('10000000-0000-0000-0000-000000000001','active'),
 ('10000000-0000-0000-0000-000000000002','inactive');
INSERT INTO public.bazaar_products VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','published'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','published'),
 ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','published'),
 ('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','published'),
 ('20000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000002','published'),
 ('20000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','draft');
INSERT INTO public.bazaar_supplier_product_links (supplier_id,product_id,review_status) VALUES
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','approved'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','approved'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','approved'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','approved'),
 ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','approved'),
 ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000006','approved');
INSERT INTO public.bazaar_order_items (product_id,quantity,created_at) VALUES
 ('20000000-0000-0000-0000-000000000001',2,now()),
 ('20000000-0000-0000-0000-000000000002',2,now()),
 ('20000000-0000-0000-0000-000000000004',1,now()),
 ('20000000-0000-0000-0000-000000000003',50,now()-interval '31 days'),
 ('20000000-0000-0000-0000-000000000005',100,now());

SET ROLE service_role;
SELECT public.t('Recording accepts a published active-store product', public.record_bazaar_product_view('20000000-0000-0000-0000-000000000001'));
SELECT public.t('A second view increments the same day', public.record_bazaar_product_view('20000000-0000-0000-0000-000000000001'));
SELECT public.t('Recording refuses an inactive store', NOT public.record_bazaar_product_view('20000000-0000-0000-0000-000000000005'));
SELECT public.t('Recording refuses a draft or unknown product', NOT public.record_bazaar_product_view('20000000-0000-0000-0000-000000000006') AND NOT public.record_bazaar_product_view('20000000-0000-0000-0000-000000000099'));
RESET ROLE;
INSERT INTO public.bazaar_product_view_days (product_id,view_date,views) VALUES
 ('20000000-0000-0000-0000-000000000001',CURRENT_DATE-40,100),
 ('20000000-0000-0000-0000-000000000002',CURRENT_DATE,20),
 ('20000000-0000-0000-0000-000000000003',CURRENT_DATE,1000);
SELECT public.t('Two views share one daily row', (SELECT views=2 FROM public.bazaar_product_view_days WHERE product_id='20000000-0000-0000-0000-000000000001' AND view_date=CURRENT_DATE));
SELECT public.t('Refused views create no rows', NOT EXISTS (SELECT 1 FROM public.bazaar_product_view_days WHERE product_id IN ('20000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000006') AND view_date=CURRENT_DATE));
INSERT INTO public.bazaar_product_view_days (product_id,view_date,views) VALUES
 ('20000000-0000-0000-0000-000000000005',CURRENT_DATE,99999);

SET ROLE anon;
SELECT public.t('Anonymous visitors can record a public product view', public.record_bazaar_product_view('20000000-0000-0000-0000-000000000002'));
SELECT public.t('Anonymous visitors cannot read the view table', public.refused('SELECT * FROM public.bazaar_product_view_days'));
SELECT public.t('Anonymous visitors cannot write the view table directly', public.refused('INSERT INTO public.bazaar_product_view_days(product_id,views) VALUES (NULL,1)'));
SELECT public.t('Anonymous visitors cannot read popularity order activity', public.refused('SELECT * FROM public.bazaar_popular_product_ids(NULL,30,200)'));
RESET ROLE;

SELECT public.t('Orders rank before views, then views break order ties', (SELECT array_agg(product_id ORDER BY order_units DESC,view_count DESC,product_id) FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,200)) = ARRAY['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000003']::uuid[]);
SELECT public.t('The 30-day window excludes old orders and views', (SELECT order_units=2 AND view_count=2 FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,200) WHERE product_id='20000000-0000-0000-0000-000000000001'));
SELECT public.t('Most-viewed product follows every product with recent orders', (SELECT order_units=0 AND view_count=1000 FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,200) WHERE product_id='20000000-0000-0000-0000-000000000003'));
SELECT public.t('Ranking excludes inactive stores, drafts and other suppliers', NOT EXISTS (SELECT 1 FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,200) WHERE product_id IN ('20000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000006')));
SELECT public.t('Ranking limit is honored', (SELECT count(*)=3 FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,3)));
SELECT public.t('Ranking limit cannot exceed 200', (SELECT count(*)<=200 FROM public.bazaar_popular_product_ids('30000000-0000-0000-0000-000000000001',30,999999)));
SELECT public.t('View totals contain no visitor identity columns', NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bazaar_product_view_days' AND column_name IN ('user_id','visitor_id','device_id','ip','ip_address','session_id')));
CREATE TABLE public.before_recovery AS SELECT * FROM public.bazaar_product_view_days;
