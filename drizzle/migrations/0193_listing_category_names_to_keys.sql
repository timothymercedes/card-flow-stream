-- Stored category display names → category keys. Keeps a copy of every changed value so it can be undone exactly.
CREATE TABLE IF NOT EXISTS public.listing_category_corrections (listing_id uuid PRIMARY KEY, old_category text, old_department text, corrected_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.listing_category_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_category_corrections FROM anon, authenticated;
GRANT ALL ON public.listing_category_corrections TO service_role;
WITH names(label, key) AS (VALUES ('Pokémon','pokemon'), ('Pokemon','pokemon'), ('One Piece','one_piece'), ('Magic: The Gathering','magic'), ('Yu-Gi-Oh!','yugioh'), ('Sports Cards','sports')),
kept AS (
  INSERT INTO public.listing_category_corrections (listing_id, old_category, old_department)
  SELECT l.id, l.category, l.department FROM public.listings l JOIN names n ON n.label = l.category
  ON CONFLICT (listing_id) DO NOTHING RETURNING listing_id)
UPDATE public.listings l SET category = n.key, department = COALESCE(l.department, 'collectibles')
FROM names n WHERE n.label = l.category AND l.id IN (SELECT listing_id FROM kept);
