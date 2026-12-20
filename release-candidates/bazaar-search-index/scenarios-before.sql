insert into t_before select term, as_visitor(search_sql(term)) from unnest(array['Quixotic','speaker','acme','electronics','LED Display','zz','no such thing','a b']) term;
insert into t_times select 'before', term, visitor_ms(search_sql(term)) from unnest(array['Quixotic','speaker','acme','no such thing']) term, generate_series(1,5);
select chk('before: a visitor finds the one published rare product, not the draft or the closed store''s', $$select (select id::text from public.bazaar_products where title = 'Quixotic Brass Astrolabe Replica') = (select ids from t_before where term='Quixotic')$$, 'true');
select chk('before: a common word fills the first page', $$select count(*)::text from regexp_split_to_table((select ids from t_before where term='speaker'), ',')$$, '12');
select chk('before: nothing matches a word no product has', $$select ids from t_before where term='no such thing'$$, 'NONE');
select chk('before: the search reads every product (no search lookup exists)', $$select (position('trgm' in plan_of('anon', search_sql('Quixotic'))) = 0)::text$$, 'true');
