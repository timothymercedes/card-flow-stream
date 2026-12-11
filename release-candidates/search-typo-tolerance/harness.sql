-- Throwaway database only: listings and profiles with the live columns the search reads; rows are invented.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
CREATE EXTENSION pg_trgm;
CREATE TABLE public.profiles (id uuid PRIMARY KEY, username text, shop_name text);
CREATE TABLE public.listings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid, title text, description text, image_url text, back_image_url text, category text, department text,
  product_details jsonb, condition text, tcg_set text, tcg_number text, price numeric, buy_now_price numeric, current_bid numeric, starting_bid numeric, is_auction boolean DEFAULT false,
  listing_type text DEFAULT 'buy_now', accepts_offers boolean DEFAULT false, quantity integer DEFAULT 1, sold_count integer DEFAULT 0, expires_at timestamptz DEFAULT now() + interval '30 days',
  auction_ends_at timestamptz, created_at timestamptz DEFAULT now(), visibility text DEFAULT 'public', auction_status text DEFAULT 'active', closed_at timestamptz);
INSERT INTO profiles VALUES ('00000000-0000-0000-0000-0000000000a1','alice','Alice Cards'), ('00000000-0000-0000-0000-0000000000a2','sneakerhub','Sneaker Hub');
INSERT INTO listings (seller_id, title, description, category, department, tcg_set, price, created_at, visibility, sold_count, closed_at, product_details) VALUES
 ('00000000-0000-0000-0000-0000000000a1','Charizard Holo 1st Edition','Shadowless base set card','pokemon','collectibles','Base Set',450,now()-interval '1 hour','public',0,null,'{"condition":"near_mint"}'),
 ('00000000-0000-0000-0000-0000000000a1','Charizard VMAX Rainbow','Champions Path','pokemon','collectibles','Champions Path',120,now()-interval '2 hours','public',0,null,'{}'),
 ('00000000-0000-0000-0000-0000000000a1','Blue-Eyes White Dragon','Legend of Blue Eyes','yugioh','collectibles','LOB',80,now()-interval '3 hours','public',0,null,'{}'),
 ('00000000-0000-0000-0000-0000000000a2','Jordan 1 Retro High Sneakers','Size 10, worn once','sneakers','fashion',null,220,now()-interval '4 hours','public',0,null,'{"brand":"Nike"}'),
 ('00000000-0000-0000-0000-0000000000a2','Makita Cordless Drill','18V with two batteries','power_tools','tools',null,95,now()-interval '5 hours','public',0,null,'{}'),
 ('00000000-0000-0000-0000-0000000000a1','Charizard private listing','hidden','pokemon','collectibles',null,10,now(),'private',0,null,'{}'),
 ('00000000-0000-0000-0000-0000000000a1','Charizard sold out','gone','pokemon','collectibles',null,10,now(),'public',1,null,'{}'),
 ('00000000-0000-0000-0000-0000000000a1','Charizard closed by a sale','gone','pokemon','collectibles',null,10,now(),'public',0,now(),'{}');
\ir live-function.sql
CREATE TABLE public.t_results(n serial, name text, ok boolean);
CREATE FUNCTION public.t(_name text, _sql text, _expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE got text;
BEGIN
  BEGIN EXECUTE _sql INTO got; got := coalesce(got, 'null'); EXCEPTION WHEN OTHERS THEN got := 'ERROR: ' || SQLERRM; END;
  INSERT INTO public.t_results(name, ok) VALUES (_name || ' -> ' || left(got, 110), got LIKE _expect);
END $f$;
-- Titles of a search answer, in order.
CREATE FUNCTION public.titles(_answer jsonb) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(i ->> 'title', ' / ' ORDER BY ord), '(none)') || ' [' || (_answer ->> 'total') || ']' FROM jsonb_array_elements(_answer -> 'items') WITH ORDINALITY x(i, ord) $$;
-- What the live search answers for a set of ordinary searches, kept to compare after the change.
CREATE TABLE public.t_live(q text, dept text, filters jsonb, answer jsonb);
INSERT INTO t_live SELECT q, d, f, search_marketplace(q, d, f) FROM (VALUES
 ('', 'all', '{}'::jsonb), ('charizard', 'all', '{}'), ('CHARIZARD holo', 'all', '{}'), ('pokemon', 'all', '{}'), ('sneaker', 'all', '{}'), ('alice', 'all', '{}'),
 ('', 'collectibles', '{}'), ('', 'all', '{"sort":"price_asc"}'), ('', 'all', '{"max_price":"100"}'), ('drill', 'tools', '{}'), ('charizard', 'all', '{"sort":"price_desc"}'),
 ('nike', 'all', '{}'), ('zzzz', 'fashion', '{}'), ('%', 'all', '{}'), ('base set', 'all', '{"category":"pokemon"}')) v(q, d, f);
