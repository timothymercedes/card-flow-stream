-- Existing catalog-matched Vault artwork as a clearly labelled presentation cover for public listings.
-- Returns only listing id and secure image URL. No Vault owner, value, cost, private notes or other field.
CREATE FUNCTION public.public_listing_presentation(_listing_ids uuid[])
RETURNS TABLE (listing_id uuid, image_url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id, v.ai_image_url
  FROM (
    SELECT DISTINCT x.id
    FROM unnest(coalesce(_listing_ids, '{}'::uuid[])) WITH ORDINALITY AS x(id, ord)
    WHERE x.ord <= 60
  ) wanted
  JOIN public.listings l ON l.id = wanted.id
  JOIN public.vault_cards v ON v.id = l.vault_card_id
  WHERE l.visibility = 'public' AND NOT l.is_demo AND NOT v.is_demo
    AND v.ai_image_url ~ '^https://' AND v.image_source = 'ai_generated'
    AND NOT v.needs_review
    AND (v.card_identity_id IS NOT NULL OR v.master_identity_id IS NOT NULL OR v.confirmed_by IS NOT NULL)
  ORDER BY l.id
$$;
REVOKE ALL ON FUNCTION public.public_listing_presentation(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_listing_presentation(uuid[]) TO anon, authenticated, service_role;
