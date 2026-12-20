-- Rehearsal seed. Never run against the shared database.
create extension if not exists pg_trgm with schema public;
create table public.t_results (n serial primary key, name text, ok boolean, got text);
create table public.t_before (term text primary key, ids text);
create table public.t_times (stage text, term text, ms numeric);
grant all on public.t_results, public.t_before, public.t_times to public; grant all on sequence public.t_results_n_seq to public;
create function public.chk(_name text, _sql text, _want text) returns void language plpgsql as $$
declare got text; begin execute _sql into got; insert into public.t_results(name, ok, got) values (_name, coalesce(got,'null') = _want, got); end $$;
-- The search exactly as the site sends it for a visitor: published products, name/brand/department contains the
-- words, newest first, first 12.
create function public.search_sql(_term text) returns text language sql immutable as $$
  select format('select id from public.bazaar_products where status = ''published'' and (title ilike %1$L or brand ilike %1$L or department ilike %1$L) order by published_at desc, id limit 12', '%' || _term || '%') $$;
create function public.fn_sql(_term text) returns text language sql immutable as $$
  select format('select id from public.bazaar_search_product_ids(%L, null, 12, 0) as id', _term) $$;
-- Runs a read as a visitor (null) or as a signed-in member, and returns the ids in order.
create function public.as_who(_who uuid, _sql text) returns text language plpgsql as $$
declare got text; begin
  if _who is null then execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true);
  else perform set_config('request.jwt.claims', json_build_object('sub', _who, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end if;
  execute 'select coalesce(string_agg(id::text, '','' order by ord), ''NONE'') from (select id, row_number() over () as ord from (' || _sql || ') q) r' into got;
  reset role; perform set_config('request.jwt.claims', '', true); return got;
exception when others then reset role; return 'ERROR: ' || sqlerrm; end $$;
create function public.as_visitor(_sql text) returns text language sql as $$ select public.as_who(null, _sql) $$;
create function public.visitor_ms(_sql text) returns numeric language plpgsql as $$
declare j json; begin
  execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true);
  execute 'explain (analyze, format json) ' || _sql into j; reset role;
  return (j->0->>'Execution Time')::numeric;
end $$;
create function public.plan_of(_who text, _sql text) returns text language plpgsql as $$
declare j json; begin
  if _who = 'anon' then execute 'set local role anon'; perform set_config('request.jwt.claims', '{}', true); end if;
  execute 'explain (format json) ' || _sql into j; reset role; return j::text;
end $$;

-- The row rules on products exactly as the live database has them (read Dec 20 2026).
alter table public.bazaar_products enable row level security;
create policy "Catalog publication AND owner boundary" on public.bazaar_products as restrictive for select using (security_catalog_visible(store_id, status));
create policy "Public sees published products" on public.bazaar_products for select to anon, authenticated using ((status = 'published') and bazaar_store_is_active(store_id));
create policy "Staff see store products" on public.bazaar_products for select to authenticated using (bazaar_store_role_in(store_id, auth.uid(), array['owner','admin','catalog','fulfillment','viewer']) or is_bazaar_admin(auth.uid()));
create policy "Catalog staff write products" on public.bazaar_products for all to authenticated using (bazaar_store_role_in(store_id, auth.uid(), array['owner','admin','catalog']) or is_bazaar_admin(auth.uid())) with check (bazaar_store_role_in(store_id, auth.uid(), array['owner','admin','catalog']) or is_bazaar_admin(auth.uid()));
-- The two lookups the live table already has besides its key.
create index if not exists bazaar_products_store_idx on public.bazaar_products (store_id, status);
create index if not exists bazaar_products_status_published_idx on public.bazaar_products (status, published_at desc);

-- One open store and one closed store, 12,000 products shaped like the live catalogue (about 65-character names,
-- ten departments, about one product in eight with a brand, about one in ten not published).
insert into public.bazaar_stores (id, slug, name, owner_id, status) values
  ('00000000-0000-0000-0000-0000000000a1', 'open-store', 'Open Store', '00000000-0000-0000-0000-000000000001', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'closed-store', 'Closed Store', '00000000-0000-0000-0000-000000000002', 'suspended');
insert into public.bazaar_products (store_id, title, department, brand, status, published_at)
select case when g % 40 = 0 then '00000000-0000-0000-0000-0000000000a2'::uuid else '00000000-0000-0000-0000-0000000000a1'::uuid end,
  (array['Wireless','Portable','Stainless Steel','Adjustable','Waterproof','Rechargeable','Foldable','Magnetic','Ergonomic','Vintage'])[1 + g % 10] || ' ' ||
  (array['Bluetooth Speaker','Phone Stand','Water Bottle','Desk Lamp','Yoga Mat','Car Charger','Storage Box','Pet Brush','Garden Hose','Camera Tripod','Travel Backpack','Kitchen Scale'])[1 + (g / 10) % 12] || ' ' ||
  (array['for Home and Office','with LED Display','Heavy Duty','2 Pack','Large Capacity','Fast Charging','for Kids','Premium Quality'])[1 + (g / 120) % 8] || ' ' || substr(md5(g::text), 1, 6),
  (array['electronics','home','sports','automotive','pets','garden','toys','fashion','beauty','office'])[1 + g % 10],
  case when g % 8 = 0 then (array['Acme','Northwind','Zephyr','Orbital'])[1 + (g / 8) % 4] end,
  case when g % 10 = 3 then 'draft' else 'published' end,
  now() - (g || ' minutes')::interval
from generate_series(1, 12000) g;
-- One rare product so a search with a single match is covered, and one hidden draft with the same rare word.
insert into public.bazaar_products (store_id, title, department, status, published_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'Quixotic Brass Astrolabe Replica', 'home', 'published', now()),
  ('00000000-0000-0000-0000-0000000000a1', 'Quixotic Hidden Draft', 'home', 'draft', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'Quixotic Closed Store Item', 'home', 'published', now());
analyze public.bazaar_products;
