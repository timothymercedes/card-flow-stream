select chk('undo: the three lookups are gone and the two earlier ones remain', $$select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname='public' and tablename='bazaar_products'$$, 'bazaar_products_pkey,bazaar_products_status_published_idx,bazaar_products_store_idx');
select chk('undo: the search step is gone', $$select count(*)::text from pg_proc where proname='bazaar_search_product_ids'$$, '0');
select chk('undo: the old way of searching still returns exactly the same products', $$select count(*)::text from t_before b where b.ids is distinct from as_visitor(search_sql(b.term))$$, '0');
select chk('undo: no record changed', $$select count(*)::text from public.bazaar_products$$, '12003');
