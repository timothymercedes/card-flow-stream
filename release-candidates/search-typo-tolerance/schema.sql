-- Typo-tolerant Marketplace search (review candidate, NOT applied to the live database).
-- Replaces search_marketplace. A search that finds something as typed returns exactly what it returns today,
-- in the same order. Only when it finds nothing are close spellings tried, and the answer then says so
-- ("close_matches": true) so the page can tell the shopper. Uses pg_trgm, which is already installed live.
-- No table, column, index or record changes. Undo: rollback.sql (the live function, unchanged).
CREATE OR REPLACE FUNCTION public.search_marketplace(_query text DEFAULT ''::text, _department text DEFAULT 'all'::text, _filters jsonb DEFAULT '{}'::jsonb, _page integer DEFAULT 1, _limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
WITH catalog AS (
 SELECT l.*, COALESCE(l.department, 'collectibles') AS dept, p.username AS storefront_username,p.shop_name AS storefront_name,
 CASE WHEN l.is_auction THEN COALESCE(l.current_bid,l.starting_bid,0) ELSE COALESCE(l.price,l.buy_now_price,0) END AS display_price
 FROM public.listings l LEFT JOIN public.profiles p ON p.id=l.seller_id
 WHERE l.visibility='public' AND l.expires_at>now() AND l.auction_status NOT IN ('draft','private','cancelled')
 -- Availability correction: a listing closed by a sale, an accepted offer, an auction or a trade, or with no stock left, is never offered.
 AND l.closed_at IS NULL AND COALESCE(l.sold_count,0) < GREATEST(1, COALESCE(l.quantity,1))
 AND (l.is_auction OR COALESCE(l.price,l.buy_now_price,0)>0 OR l.accepts_offers OR l.listing_type IN ('offer','trade'))
), filtered AS (
 SELECT l.*, lower(concat_ws(' ',title,description,category,dept,replace(dept,'_',' '),tcg_set,tcg_number,product_details::text,storefront_username,storefront_name, CASE dept WHEN 'collectibles' THEN 'Trading Cards Collectibles' WHEN 'tools' THEN 'Tools Equipment Power tools' WHEN 'home' THEN 'Home Furniture' WHEN 'sports_outdoors' THEN 'Sports Outdoors' WHEN 'business' THEN 'Business Industrial' WHEN 'music' THEN 'Music Entertainment' ELSE dept END, CASE category WHEN 'pokemon' THEN 'Pokémon Pokemon' WHEN 'one_piece' THEN 'One Piece' WHEN 'magic' THEN 'Magic The Gathering' WHEN 'yugioh' THEN 'Yu-Gi-Oh' WHEN 'sports' THEN 'Sports Cards' ELSE replace(category,'_',' ') END)) AS hay,
 lower(concat_ws(' ',title,tcg_set,storefront_name,replace(dept,'_',' '), CASE category WHEN 'pokemon' THEN 'Pokemon' WHEN 'one_piece' THEN 'One Piece' WHEN 'magic' THEN 'Magic The Gathering' WHEN 'yugioh' THEN 'Yu-Gi-Oh Yugioh' WHEN 'sports' THEN 'Sports Cards' ELSE replace(category,'_',' ') END)) AS hay_short
 FROM catalog l WHERE (_department='all' OR l.dept=_department)
 AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(_filters)='object' THEN _filters ELSE '{}'::jsonb END) f WHERE f.value<>'' AND CASE
 WHEN f.key='category' THEN l.category IS DISTINCT FROM f.value
 WHEN f.key='condition' THEN COALESCE(l.product_details->>'condition',l.condition::text,'')<>f.value
 WHEN f.key='set' THEN strpos(lower(COALESCE(l.tcg_set,'')),lower(f.value))=0
 WHEN f.key='number' THEN strpos(lower(COALESCE(l.tcg_number,'')),lower(f.value))=0
 WHEN f.key='min_price' THEN CASE WHEN f.value ~ '^\d+(\.\d+)?$' THEN display_price<f.value::numeric ELSE true END
 WHEN f.key='max_price' THEN CASE WHEN f.value ~ '^\d+(\.\d+)?$' THEN display_price>f.value::numeric ELSE true END
 WHEN f.key='max_mileage' THEN CASE WHEN f.value ~ '^\d+$' AND COALESCE(l.product_details->>'mileage','') ~ '^\d+$' THEN (l.product_details->>'mileage')::numeric>f.value::numeric ELSE true END
 WHEN f.key='kind' THEN CASE f.value WHEN 'auction' THEN NOT l.is_auction WHEN 'buy_now' THEN l.is_auction OR display_price<=0 WHEN 'make_offer' THEN NOT (l.accepts_offers OR l.listing_type='offer') WHEN 'ending_soon' THEN l.auction_ends_at IS NULL OR l.auction_ends_at<=now() OR l.auction_ends_at>now()+interval '24 hours' WHEN 'trending' THEN NOT(l.is_auction AND COALESCE(l.current_bid,0)>COALESCE(l.starting_bid,0)) ELSE false END
 WHEN f.key='sort' THEN false
 ELSE strpos(lower(COALESCE(l.product_details->>f.key,'')),lower(f.value))=0 END)
), q AS (
 SELECT lower(left(trim(_query),200)) AS v
), exact AS (
 SELECT f.*, 0 AS typo, 1::real AS closeness FROM filtered f, q WHERE q.v='' OR strpos(f.hay,q.v)>0
), matched AS (
 SELECT * FROM exact
 UNION ALL
 -- Spelling tolerance: used only when the search as typed finds nothing. Every word of four letters or more must
 -- be close to a word in the item's title, set, category, department or shop name; shorter words must appear as typed.
 SELECT f.*, 1 AS typo, public.strict_word_similarity(q.v, f.hay_short) AS closeness FROM filtered f, q
 WHERE length(q.v) >= 4 AND NOT EXISTS (SELECT 1 FROM exact)
 AND (SELECT bool_and(strpos(f.hay, w) > 0 OR (length(w) >= 4 AND public.strict_word_similarity(w, f.hay_short) >= 0.42))
      FROM unnest(string_to_array(q.v, ' ')) AS w WHERE w <> '')
), page AS (
 SELECT jsonb_build_object('id',id,'title',title,'description',description,'image_url',image_url,'back_image_url',back_image_url,'seller_id',seller_id,'category',category,'department',dept,'product_details',product_details,'condition',condition,'tcg_set',tcg_set,'tcg_number',tcg_number,'price',price,'buy_now_price',buy_now_price,'current_bid',current_bid,'starting_bid',starting_bid,'is_auction',is_auction,'listing_type',listing_type,'accepts_offers',accepts_offers,'quantity',quantity,'sold_count',sold_count,'expires_at',expires_at,'auction_ends_at',auction_ends_at,'created_at',created_at,'storefront_name',storefront_name,'storefront_username',storefront_username) AS item
 FROM matched ORDER BY CASE WHEN _filters->>'sort' IS NULL OR _filters->>'sort'='' THEN closeness END DESC NULLS LAST, CASE WHEN _filters->>'sort'='price_asc' THEN display_price END ASC, CASE WHEN _filters->>'sort'='price_desc' THEN display_price END DESC, CASE WHEN _filters->>'sort'='ending_soon' THEN auction_ends_at END ASC NULLS LAST,created_at DESC,id
 LIMIT greatest(1,least(_limit,60)) OFFSET (greatest(1,least(_page,10000))-1)*greatest(1,least(_limit,60))
) SELECT jsonb_build_object('items',COALESCE((SELECT jsonb_agg(item) FROM page),'[]'::jsonb),'total',(SELECT count(*) FROM matched),'close_matches',COALESCE((SELECT bool_or(typo=1) FROM matched),false));
$function$
;
