UPDATE public.listings l SET category = c.old_category, department = c.old_department FROM public.listing_category_corrections c WHERE c.listing_id = l.id;
DROP TABLE IF EXISTS public.listing_category_corrections;
